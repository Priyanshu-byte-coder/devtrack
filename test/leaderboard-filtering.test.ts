import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

// Outside a Next.js request there is no data cache: run cached functions directly.
vi.mock("next/cache", () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidateTag: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({ in: () => Promise.resolve({ data: [], error: null }) }),
    }),
  },
}));

import {
  getLeaderboardData,
  filterLeaderboardByLanguage,
  type LeaderboardPayload,
} from "../src/lib/leaderboard";
import * as githubApp from "@/lib/github-app";

describe("filterLeaderboardByLanguage", () => {
  const mockPayload: LeaderboardPayload = {
    generatedAt: "2026-06-10T12:00:00.000Z",
    refreshSeconds: 3600,
    leaders: {
      streak: [
        {
          id: "u1",
          rank: 1,
          username: "user1",
          avatarUrl: "",
          profileUrl: "",
          streak: 5,
          commits: 10,
          prs: 2,
          score: 41,
          isSponsor: false,
        },
        {
          id: "u2",
          rank: 2,
          username: "user2",
          avatarUrl: "",
          profileUrl: "",
          streak: 4,
          commits: 5,
          prs: 1,
          score: 28,
          isSponsor: false,
        },
      ],
      commits: [
        {
          id: "u1",
          rank: 1,
          username: "user1",
          avatarUrl: "",
          profileUrl: "",
          streak: 5,
          commits: 10,
          prs: 2,
          score: 41,
          isSponsor: false,
        },
        {
          id: "u2",
          rank: 2,
          username: "user2",
          avatarUrl: "",
          profileUrl: "",
          streak: 4,
          commits: 5,
          prs: 1,
          score: 28,
          isSponsor: false,
        },
      ],
      prs: [
        {
          id: "u1",
          rank: 1,
          username: "user1",
          avatarUrl: "",
          profileUrl: "",
          streak: 5,
          commits: 10,
          prs: 2,
          score: 41,
          isSponsor: false,
        },
        {
          id: "u2",
          rank: 2,
          username: "user2",
          avatarUrl: "",
          profileUrl: "",
          streak: 4,
          commits: 5,
          prs: 1,
          score: 28,
          isSponsor: false,
        },
      ],
    },
  };

  const originalFetch = global.fetch;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    global.fetch = originalFetch;
    vi.unstubAllEnvs();
  });

  it("returns original payload if no language specified", async () => {
    const result = await filterLeaderboardByLanguage(mockPayload, "");
    expect(result).toEqual(mockPayload);
  });

  it("filters users based on language repositories", async () => {
    // Mock fetch to return repo matches for user1, but not user2
    (global.fetch as any).mockImplementation((url: string) => {
      const decodedUrl = decodeURIComponent(url);
      if (decodedUrl.includes("user:user1")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ items: [{ full_name: "user1/repo1" }] }),
        });
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ items: [] }),
      });
    });

    const result = await filterLeaderboardByLanguage(mockPayload, "typescript");

    expect(result.leaders.streak).toHaveLength(1);
    expect(result.leaders.streak[0].username).toBe("user1");

    expect(result.leaders.commits).toHaveLength(1);
    expect(result.leaders.commits[0].username).toBe("user1");

    expect(result.leaders.prs).toHaveLength(1);
    expect(result.leaders.prs[0].username).toBe("user1");
  });

  it("searches once per player, not once per board", async () => {
    (global.fetch as any).mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ items: [{ full_name: "x/y" }] }),
    });

    await filterLeaderboardByLanguage(mockPayload, "rust");

    // Two players on three boards: two searches, not six.
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it("leaves a player out when GitHub can't answer", async () => {
    (global.fetch as any).mockImplementation((url: string) =>
      Promise.resolve(
        decodeURIComponent(url).includes("user:user1")
          ? { ok: false, status: 403, json: () => Promise.resolve({}) }
          : {
              ok: true,
              json: () => Promise.resolve({ items: [{ full_name: "u/r" }] }),
            }
      )
    );

    const result = await filterLeaderboardByLanguage(mockPayload, "go");

    expect(result.leaders.commits.map((e) => e.username)).toEqual(["user2"]);
    expect(
      result.leaders.streak.map((e) => ({ u: e.username, r: e.rank }))
    ).toEqual([{ u: "user2", r: 1 }]);
    expect(
      result.leaders.commits.map((e) => ({ u: e.username, r: e.rank }))
    ).toEqual([{ u: "user2", r: 1 }]);
    expect(
      result.leaders.prs.map((e) => ({ u: e.username, r: e.rank }))
    ).toEqual([{ u: "user2", r: 1 }]);
    // Must not mutate the cached source entries.
    expect(mockPayload.leaders.commits[1].rank).toBe(2);
  });

  it("resolves the server token once via resolveServerGitHubToken when players lack user tokens", async () => {
    delete process.env.GITHUB_TOKEN;
    const tokenSpy = vi
      .spyOn(githubApp, "resolveServerGitHubToken")
      .mockResolvedValue("test-app-auth");
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ items: [{ full_name: "user/repo" }] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    try {
      const result = await filterLeaderboardByLanguage(
        mockPayload,
        "typescript"
      );

      expect(tokenSpy).toHaveBeenCalledTimes(1);
      expect(fetchMock).toHaveBeenCalledTimes(2);
      for (const call of fetchMock.mock.calls) {
        expect(call[1]?.headers?.Authorization).toBe("Bearer test-app-auth");
      }
      expect(result.leaders.commits).toHaveLength(2);
    } finally {
      tokenSpy.mockRestore();
    }
  });

  describe("Playwright leaderboard fixture", () => {
    beforeEach(() => {
      vi.stubEnv("PLAYWRIGHT_TEST", "true");
    });

    it("uses period-specific commit and pull request counts", async () => {
      const [allTime, thisWeek] = await Promise.all([
        getLeaderboardData(false, { period: "all" }),
        getLeaderboardData(false, { period: "week" }),
      ]);

      expect(allTime).not.toBeNull();
      expect(thisWeek).not.toBeNull();
      expect(thisWeek?.leaders.commits[0]?.commits).not.toBe(
        allTime?.leaders.commits[0]?.commits
      );
      expect(thisWeek?.leaders.prs[0]?.prs).not.toBe(
        allTime?.leaders.prs[0]?.prs
      );
    });

    it("filters demo languages without making GitHub requests", async () => {
      const leaderboard = await getLeaderboardData(false, { period: "all" });
      const fetchSpy = vi.fn();
      vi.stubGlobal("fetch", fetchSpy);

      expect(leaderboard).not.toBeNull();
      if (!leaderboard) return;

      const filtered = await filterLeaderboardByLanguage(
        leaderboard,
        "typescript"
      );

      expect(filtered.leaders.commits.map((entry) => entry.username)).toEqual([
        "playwright-user",
        "a-very-long-github-username-here",
        "dev-three",
      ]);
      expect(filtered.leaders.commits.map((entry) => entry.rank)).toEqual([
        1, 2, 3,
      ]);
      expect(fetchSpy).not.toHaveBeenCalled();
    });
  });
});
