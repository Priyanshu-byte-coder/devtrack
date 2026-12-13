import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  cacheGet: vi.fn(),
  cacheSet: vi.fn(),
  invalidateLeaderboardCache: vi.fn(),
  revalidateTag: vi.fn(),
  from: vi.fn(),
  getUpstashConfig: vi.fn(),
  upstashTryAcquireLock: vi.fn(),
  upstashReleaseLock: vi.fn(),
  upstashRateLimitFixedWindow: vi.fn(),
  resolveServerGitHubToken: vi.fn(),
  githubRequest: vi.fn(),
}));

vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: mocks.revalidateTag,
}));

vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: mocks.cacheGet,
  cacheGetMany: vi.fn().mockResolvedValue(new Map()),
  cacheSet: mocks.cacheSet,
  cacheDelete: vi.fn(),
  invalidateLeaderboardCache: mocks.invalidateLeaderboardCache,
  isMetricsCacheBypassed: (req: NextRequest) =>
    req.nextUrl.searchParams.get("refresh") === "1",
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.from },
}));

vi.mock("@/lib/crypto", () => ({
  decryptToken: vi.fn(() => null),
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: mocks.getUpstashConfig,
  upstashTryAcquireLock: mocks.upstashTryAcquireLock,
  upstashReleaseLock: mocks.upstashReleaseLock,
  upstashRateLimitFixedWindow: mocks.upstashRateLimitFixedWindow,
}));

vi.mock("@/lib/github-app", () => ({
  resolveServerGitHubToken: mocks.resolveServerGitHubToken,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

function mockEmptyUsersQuery(delayMs = 0) {
  mocks.from.mockImplementation(() => ({
    select: () => ({
      eq: () => ({
        eq: () => ({
          order: () => ({
            limit: async () => {
              if (delayMs > 0) {
                await new Promise((r) => setTimeout(r, delayMs));
              }
              return { data: [], error: null };
            },
          }),
        }),
      }),
    }),
  }));
}

describe("leaderboard stampede protection, write-before-invalidate, and App token fallback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cacheGet.mockResolvedValue(null);
    mocks.cacheSet.mockResolvedValue(undefined);
    mocks.invalidateLeaderboardCache.mockResolvedValue(undefined);
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.test",
      token: "token",
    });
    mocks.upstashTryAcquireLock.mockResolvedValue(true);
    mocks.upstashReleaseLock.mockResolvedValue(true);
    mocks.upstashRateLimitFixedWindow.mockResolvedValue({ allowed: true });
    mocks.resolveServerGitHubToken.mockResolvedValue("test-app-auth");
    mockEmptyUsersQuery();
  });

  it("coalesces concurrent getLeaderboardData calls and coordinates via Redis lock", async () => {
    mockEmptyUsersQuery(25);
    const { clearLeaderboardCache, getLeaderboardData } =
      await import("@/lib/leaderboard");
    await clearLeaderboardCache();
    vi.clearAllMocks();
    mockEmptyUsersQuery(25);
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.test",
      token: "token",
    });
    mocks.upstashTryAcquireLock.mockResolvedValue(true);
    mocks.upstashReleaseLock.mockResolvedValue(true);

    const [a, b, c] = await Promise.all([
      getLeaderboardData(false, { period: "week" }),
      getLeaderboardData(false, { period: "week" }),
      getLeaderboardData(true, { period: "week" }),
    ]);

    expect(a).not.toBeNull();
    expect(b?.generatedAt).toBe(a?.generatedAt);
    expect(c?.generatedAt).toBe(a?.generatedAt);
    expect(mocks.from).toHaveBeenCalledTimes(1);
    expect(mocks.upstashTryAcquireLock).toHaveBeenCalledTimes(1);
    expect(mocks.upstashTryAcquireLock).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "leaderboard:build-lock:v1:leaderboard:v1:week",
      })
    );
    expect(mocks.upstashReleaseLock).toHaveBeenCalledTimes(1);
  });

  it("skips building and returns null when another worker holds the Redis lock on a cold cache", async () => {
    const { clearLeaderboardCache, getLeaderboardData } =
      await import("@/lib/leaderboard");
    await clearLeaderboardCache();
    vi.clearAllMocks();
    mocks.cacheGet.mockResolvedValue(null);
    mocks.getUpstashConfig.mockReturnValue({
      url: "https://redis.test",
      token: "token",
    });
    mocks.upstashTryAcquireLock.mockResolvedValue(false);

    const result = await getLeaderboardData(false, { period: "month" });

    expect(result).toBeNull();
    expect(mocks.from).not.toHaveBeenCalled();
    expect(mocks.upstashReleaseLock).not.toHaveBeenCalled();
  });

  it("writes refreshed board before invalidating derived subkeys in refreshLeaderboardCache", async () => {
    const { refreshLeaderboardCache } = await import("@/lib/leaderboard");

    await refreshLeaderboardCache({ period: "all" });

    expect(mocks.cacheSet).toHaveBeenCalledWith(
      "leaderboard:v1:all",
      expect.any(Object),
      expect.any(Number)
    );
    expect(mocks.invalidateLeaderboardCache).toHaveBeenCalledWith("all");
    expect(mocks.cacheSet.mock.invocationCallOrder[0]).toBeLessThan(
      mocks.invalidateLeaderboardCache.mock.invocationCallOrder[0]
    );
  });

  it("resolves GitHub App installation token once via resolveServerGitHubToken in filterLeaderboardByLanguage", async () => {
    delete process.env.GITHUB_TOKEN;
    mocks.from.mockImplementation(() => ({
      select: () => ({
        in: async () => ({ data: [], error: null }),
      }),
    }));
    mocks.githubRequest.mockResolvedValue({
      ok: true,
      json: async () => ({ items: [{ full_name: "user/repo" }] }),
    });

    const { filterLeaderboardByLanguage } = await import("@/lib/leaderboard");
    const board = {
      generatedAt: "2026-12-10T00:00:00.000Z",
      refreshSeconds: 10800,
      leaders: {
        streak: [
          {
            id: "u1",
            rank: 1,
            username: "alice",
            avatarUrl: "",
            profileUrl: "/u/alice",
            streak: 5,
            commits: 10,
            prs: 1,
            score: 50,
            isSponsor: false,
          },
          {
            id: "u2",
            rank: 2,
            username: "bob",
            avatarUrl: "",
            profileUrl: "/u/bob",
            streak: 3,
            commits: 8,
            prs: 1,
            score: 40,
            isSponsor: false,
          },
        ],
        commits: [],
        prs: [],
      },
    };

    const filtered = await filterLeaderboardByLanguage(board, "typescript");

    expect(mocks.resolveServerGitHubToken).toHaveBeenCalledTimes(1);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    for (const call of mocks.githubRequest.mock.calls) {
      expect(call[1]?.headers?.Authorization).toBe("Bearer test-app-auth");
    }
    expect(filtered.leaders.streak).toHaveLength(2);
  });

  it("acquires distributed lock for authorized refresh=1 in GET /api/leaderboard and returns 503 when locked", async () => {
    vi.stubEnv("CRON_SECRET", "cron-secret");
    mocks.upstashTryAcquireLock.mockResolvedValue(false);
    const { GET } = await import("@/app/api/leaderboard/route");

    const res = await GET(
      new NextRequest("http://localhost/api/leaderboard?refresh=1&period=all", {
        headers: {
          "x-real-ip": "203.0.113.10",
          authorization: "Bearer cron-secret",
        },
      })
    );

    expect(res.status).toBe(503);
    expect(mocks.upstashTryAcquireLock).toHaveBeenCalledWith(
      expect.objectContaining({
        key: "leaderboard:build-lock:v1:leaderboard:v1:all",
      })
    );
    expect(mocks.from).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });
});
