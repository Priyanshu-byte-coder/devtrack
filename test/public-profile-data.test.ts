import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  fetchPublicTopRepos,
  fetchPublicContributions,
  fetchPublicStreak,
  fetchTopLanguage,
  fetchPublicGists,
  fetchPublicProfile,
  filterPublicProfileData,
  type PublicProfileData,
} from "../src/lib/public-profile-data";

import { getUserByUsername, supabaseAdmin } from "@/lib/supabase";
import { resolveServerGitHubToken } from "@/lib/github-app";

vi.mock("@/lib/github-app", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-app")>()),
  resolveServerGitHubToken: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({getUserByUsername: vi.fn().mockResolvedValue(null), supabaseAdmin: {from: vi.fn()}}));

describe("public-profile-data", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.mocked(supabaseAdmin.from).mockReset();
  });

  describe("Playwright profile fixture", () => {
    it("keeps recent contributions and streak details on one timeline", async () => {
      vi.stubEnv("PLAYWRIGHT_TEST", "true");

      const profile = await fetchPublicProfile("playwright-user");

      expect(profile).not.toBeNull();
      if (!profile) return;

      const activity = Object.entries(profile.contributions.data).sort(
        ([first], [second]) => first.localeCompare(second)
      );
      const activityTotal = activity.reduce((sum, [, count]) => sum + count, 0);
      const lastActivityDate = activity.at(-1)?.[0] ?? null;

      expect(activityTotal).toBe(profile.contributions.total);
      expect(activity).toHaveLength(profile.streak.current);
      expect(profile.streak.longest).toBeGreaterThanOrEqual(
        profile.streak.current
      );
      expect(profile.streak.totalActiveDays).toBeGreaterThanOrEqual(
        activity.length
      );
      for (let index = 1; index < activity.length; index += 1) {
        const previousDate = new Date(`${activity[index - 1][0]}T00:00:00Z`);
        const currentDate = new Date(`${activity[index][0]}T00:00:00Z`);
        expect(currentDate.getTime() - previousDate.getTime()).toBe(
          24 * 60 * 60 * 1000
        );
      }
      expect(profile.streak.lastCommitDate).toBe(lastActivityDate);
      expect(lastActivityDate).toBe(new Date().toISOString().slice(0, 10));
    });
  });

  it.each([
    { stored: ["opensource", "unknown"], expected: ["opensource"] },
    { stored: ["streak"], expected: ["streak"] },
    { stored: [], expected: [] },
  ])("returns only recognized stored widgets: $stored", async ({ stored, expected }) => {
    vi.mocked(resolveServerGitHubToken).mockResolvedValueOnce(undefined);
    const user = {
      id: "widget-owner-id",
      github_login: "widget-owner",
    } as NonNullable<Awaited<ReturnType<typeof getUserByUsername>>>;
    vi.mocked(getUserByUsername).mockResolvedValueOnce(user);
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [] }),
      single: vi.fn().mockResolvedValue({ data: { public_widgets: stored } }),
    };
    vi.mocked(supabaseAdmin.from).mockImplementation(
      () => builder as unknown as ReturnType<typeof supabaseAdmin.from>
    );
    vi.mocked(fetch).mockImplementation(async (input) =>
      Response.json(String(input).includes("/repos?") ? [] : {
        total_count: 0,
        items: [],
      })
    );

    const profile = await fetchPublicProfile("widget-owner");

    expect(profile?.publicWidgets).toEqual(expected);
    expect(builder.single).toHaveBeenCalledOnce();
  });

  it("labels an incomplete REST language sample on the public profile", async () => {
    vi.mocked(resolveServerGitHubToken).mockResolvedValueOnce(undefined);
    vi.mocked(getUserByUsername).mockResolvedValueOnce({
      id: "sample-owner-id",
      github_login: "sample-owner",
    } as NonNullable<Awaited<ReturnType<typeof getUserByUsername>>>);
    const builder = {
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockResolvedValue({ data: [] }),
      single: vi
        .fn()
        .mockResolvedValue({ data: { public_widgets: ["languages"] } }),
    };
    vi.mocked(supabaseAdmin.from).mockImplementation(
      () => builder as unknown as ReturnType<typeof supabaseAdmin.from>
    );
    vi.mocked(fetch).mockImplementation(async (input) =>
      String(input).includes("/users/sample-owner/repos?")
        ? Response.json(
            [{ language: "Rust" }, { language: null }, { language: "Go" }],
            {
              headers: {
                Link: '<https://api.github.com/users/sample-owner/repos?page=2>; rel="next"',
                "X-RateLimit-Remaining": "0",
              },
            }
          )
        : Response.json({ total_count: 0, items: [] })
    );

    const profile = await fetchPublicProfile("sample-owner");
    expect(profile?.topLanguages).toEqual([
      { name: "Go", count: 1, percentage: 50 },
      { name: "Rust", count: 1, percentage: 50 },
    ]);
    expect(profile?.topLanguagesSampleSize).toBe(2);
    expect(filterPublicProfileData(profile!).topLanguagesSampleSize).toBe(2);
    expect(
      vi
        .mocked(fetch)
        .mock.calls.filter(([url]) =>
          String(url).includes("/users/sample-owner/repos?")
        )
    ).toHaveLength(1);
  });

  describe("fetchPublicTopRepos", () => {
    it("should return sorted top repositories on successful API response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          total_count: 3,
          items: [
            { repository: { full_name: "owner/repo-a", html_url: "https://github.com/owner/repo-a" } },
            { repository: { full_name: "owner/repo-a", html_url: "https://github.com/owner/repo-a" } },
            { repository: { full_name: "owner/repo-b", html_url: "https://github.com/owner/repo-b" } },
          ],
        }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const repos = await fetchPublicTopRepos("user123");
      expect(repos.length).toBe(2);
      expect(repos[0].name).toBe("owner/repo-a");
      expect(repos[0].commits).toBe(2);
      expect(repos[1].name).toBe("owner/repo-b");
      expect(repos[1].commits).toBe(1);
    });

    it("should reject on failed API response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: false });
      vi.stubGlobal("fetch", mockFetch);

      await expect(fetchPublicTopRepos("user123")).rejects.toThrow();
    });
  });

  describe("filterPublicProfileData", () => {
    it("removes disabled widget data from the public response", () => {
      const profile = {
        publicWidgets: ["contributions"],
        streak: { current: 4 },
        contributions: { days: 30, total: 12, data: {} },
        topLanguages: [{ name: "TypeScript", count: 1, percentage: 100 }],
        topLanguagesSampleSize: 1,
        pullRequests: 8,
      } as unknown as PublicProfileData;

      const filtered = filterPublicProfileData(profile);

      expect(filtered.contributions).toEqual(profile.contributions);
      expect(filtered).not.toHaveProperty("streak");
      expect(filtered).not.toHaveProperty("topLanguages");
      expect(filtered).not.toHaveProperty("topLanguagesSampleSize");
      expect(filtered).not.toHaveProperty("pullRequests");
    });
  });

  describe("fetchPublicGists", () => {
    it("should return the public gist count on successful API response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ public_gists: 7 }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const gists = await fetchPublicGists("user123");
      expect(gists).toBe(7);
    });

    it("should reject on failed API response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: false });
      vi.stubGlobal("fetch", mockFetch);

      await expect(fetchPublicGists("user123")).rejects.toThrow();
    });
  });

  describe("fetchPublicContributions", () => {
    it("should aggregate commits by day on successful response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          total_count: 3,
          items: [
            { commit: { author: { date: "2026-05-10T12:00:00Z" } } },
            { commit: { author: { date: "2026-05-10T15:00:00Z" } } },
            { commit: { author: { date: "2026-05-11T12:00:00Z" } } },
          ],
        }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const contributions = await fetchPublicContributions("user123");
      expect(contributions.total).toBe(3);
      expect(contributions.data["2026-05-10"]).toBe(2);
      expect(contributions.data["2026-05-11"]).toBe(1);
    });
  });

  describe("fetchPublicStreak", () => {
    beforeEach(() => {
      vi.mocked(resolveServerGitHubToken).mockResolvedValue("server-token");
    });

    afterEach(() => {
      vi.mocked(resolveServerGitHubToken).mockReset();
    });

    it("should compute current and longest streak correctly", async () => {
      // Commits today, yesterday and the day before: contributions on the
      // calendar (test/commit-timeline-shim builds it from these).
      const today = new Date().toISOString().slice(0, 10);
      const yesterday = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      const twoDaysAgo = new Date(Date.now() - 2 * 86400000).toISOString().slice(0, 10);

      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({
          total_count: 3,
          items: [
            { commit: { author: { date: today } } },
            { commit: { author: { date: yesterday } } },
            { commit: { author: { date: twoDaysAgo } } },
          ],
        }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const streak = await fetchPublicStreak("user123");
      expect(streak.current).toBe(3);
      expect(streak.longest).toBe(3);
      expect(streak.totalActiveDays).toBe(3);
      expect(streak.complete).toBe(true);
    });

    it("marks the streak incomplete without a server token", async () => {
      vi.mocked(resolveServerGitHubToken).mockResolvedValue(undefined);
      const mockFetch = vi.fn();
      vi.stubGlobal("fetch", mockFetch);

      const streak = await fetchPublicStreak("no-token-user");

      expect(streak).toMatchObject({ current: 0, complete: false });
      expect(streak.partialReason).toMatch(/token/);
      expect(mockFetch).not.toHaveBeenCalled();
    });

    it("should reject on failed API response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: false });
      vi.stubGlobal("fetch", mockFetch);

      await expect(fetchPublicStreak("failed-user")).rejects.toThrow();
    });

    it.each(["Mars/Olympus", ""])(
      "falls back to UTC when member timezone is %j",
      async (timezone) => {
        vi.mocked(supabaseAdmin.from).mockReturnValue({
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockResolvedValue({ data: [], error: null }),
          }),
        } as never);

        const today = new Date().toISOString().slice(0, 10);
        const yesterday = new Date(Date.now() - 86400000)
          .toISOString()
          .slice(0, 10);

        const mockFetch = vi.fn().mockResolvedValue({
          ok: true,
          json: async () => ({
            total_count: 2,
            items: [
              { commit: { author: { date: today } } },
              { commit: { author: { date: yesterday } } },
            ],
          }),
        });
        vi.stubGlobal("fetch", mockFetch);

        const username = timezone ? "invalid-tz-user" : "empty-tz-user";
        const streak = await fetchPublicStreak(username, {
          id: "u1",
          timezone,
        });
        expect(streak.current).toBe(2);
        expect(streak.longest).toBe(2);
        expect(streak.complete).toBe(true);
      }
    );
  });

  describe("fetchTopLanguage", () => {
    it("should extract most frequent repository language", async () => {
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: async () => [
          { language: "TypeScript" },
          { language: "TypeScript" },
          { language: "Python" },
          { language: null },
        ],
      });
      vi.stubGlobal("fetch", mockFetch);

      const topLang = await fetchTopLanguage("user123");
      expect(topLang).toBe("TypeScript");
    });

    it("should return null on failed API response", async () => {
      const mockFetch = vi.fn().mockResolvedValue({ ok: false });
      vi.stubGlobal("fetch", mockFetch);

      const topLang = await fetchTopLanguage("user123");
      expect(topLang).toBeNull();
    });
  });
});
