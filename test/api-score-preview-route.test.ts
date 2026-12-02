import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/score-preview/route";
import type { DuelFighter } from "@/lib/duel";
import type { LeaderboardEntry, LeaderboardPayload } from "@/lib/leaderboard";

const mocks = vi.hoisted(() => ({
  check: vi.fn(),
  getClientIp: vi.fn(() => "203.0.113.7"),
  getDuelFighter: vi.fn(),
  getLeaderboardData: vi.fn(),
}));

vi.mock("@/lib/rate-limit", () => ({
  createMemoryFixedWindowRateLimiter: vi.fn(() => ({ check: mocks.check })),
  getClientIp: mocks.getClientIp,
}));

// The route is public and reads GitHub data through these two modules.
vi.mock("@/lib/duel-data", () => ({ getDuelFighter: mocks.getDuelFighter }));
vi.mock("@/lib/leaderboard", () => ({
  getLeaderboardData: mocks.getLeaderboardData,
}));

vi.mock("@/lib/github-busy", () => ({
  isGitHubBusyError: (error: unknown) =>
    error instanceof Error && error.message === "busy",
}));

function request(user?: string) {
  const url = new URL("http://localhost/api/score-preview");
  if (user !== undefined) url.searchParams.set("user", user);
  return new NextRequest(url);
}

const FIGHTER: DuelFighter = {
  login: "octocat",
  name: "The Octocat",
  member: true,
  tier: "gold",
  level: 12,
  rank: 42,
  rankEstimated: true,
  topLanguage: "TypeScript",
  stats: {
    score: 800,
    streak: 5,
    longestStreak: 10,
    activeDays: 120,
    contributions: 200,
    commits: 300,
    prs: 20,
    reviews: 4,
  },
};

function entry(id: string): LeaderboardEntry {
  return {
    id,
    rank: 1,
    username: id,
    avatarUrl: "",
    profileUrl: "",
    streak: 1,
    commits: 1,
    prs: 1,
    score: 100,
    isSponsor: false,
    scoreV2: 500,
    tier: "gold",
  };
}

const BOARD: LeaderboardPayload = {
  generatedAt: "2026-11-30T00:00:00Z",
  refreshSeconds: 3600,
  leaders: { streak: [entry("alice")], commits: [entry("bob")], prs: [] },
};

describe("GET /api/score-preview", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.check.mockReturnValue({ allowed: true, remaining: 11, reset: 0 });
    mocks.getDuelFighter.mockResolvedValue(FIGHTER);
    mocks.getLeaderboardData.mockResolvedValue(BOARD);
  });

  it("returns 429 with Retry-After when the rate limiter says no", async () => {
    mocks.check.mockReturnValue({ allowed: false, remaining: 0, reset: 0 });

    const res = await GET(request("octocat"));

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(await res.json()).toEqual({ error: "slow-down" });
    expect(mocks.getDuelFighter).not.toHaveBeenCalled();
  });

  it("returns the score preview and cache headers on the happy path", async () => {
    const res = await GET(request("@octocat"));

    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe(
      "public, max-age=300, s-maxage=1800, stale-while-revalidate=86400"
    );
    // Two distinct board players, plus the guest asking for a preview.
    expect(await res.json()).toEqual({
      login: "octocat",
      name: "The Octocat",
      member: true,
      tier: "gold",
      level: 12,
      rank: 42,
      rankEstimated: true,
      players: 3,
      streak: 5,
      contributions: 200,
      prs: 20,
      topLanguage: "TypeScript",
    });
    expect(mocks.check).toHaveBeenCalledWith("score:203.0.113.7", 12);
    expect(mocks.getDuelFighter).toHaveBeenCalledWith("octocat");
    expect(mocks.getLeaderboardData).toHaveBeenCalledWith(false, {
      period: "all",
    });
  });

  it("does not increment players when rankEstimated is false and falls back when leaderboard fails", async () => {
    mocks.getDuelFighter.mockResolvedValue({
      ...FIGHTER,
      rankEstimated: false,
    });
    mocks.getLeaderboardData.mockRejectedValue(new Error("db down"));

    const res = await GET(request("octocat"));

    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({
      rankEstimated: false,
      players: 0,
    });
  });

  it("returns 400 for a missing or invalid username", async () => {
    const missingRes = await GET(request());
    expect(missingRes.status).toBe(400);
    expect(await missingRes.json()).toEqual({ error: "invalid" });

    const invalidRes = await GET(request("-bad-user"));
    expect(invalidRes.status).toBe(400);
    expect(await invalidRes.json()).toEqual({ error: "invalid" });

    expect(mocks.check).not.toHaveBeenCalled();
  });

  it("returns 404 when GitHub has no such user", async () => {
    mocks.getDuelFighter.mockResolvedValue(null);

    const res = await GET(request("octocat"));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "not-found" });
  });

  it("returns 503 when GitHub is busy", async () => {
    mocks.getDuelFighter.mockRejectedValue(new Error("busy"));

    const res = await GET(request("octocat"));

    expect(res.status).toBe(503);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(await res.json()).toEqual({ error: "busy" });
  });

  it("rethrows unexpected non-busy errors", async () => {
    mocks.getDuelFighter.mockRejectedValue(new Error("unexpected"));

    await expect(GET(request("octocat"))).rejects.toThrow("unexpected");
  });
});
