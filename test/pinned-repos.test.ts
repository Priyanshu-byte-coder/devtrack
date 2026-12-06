import { describe, it, expect, vi, beforeEach } from "vitest";

describe("pinned-repos", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("counts UTC days once, including the full first day, across daylight saving", async () => {
    vi.stubEnv("TZ", "America/New_York");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-10T23:30:00Z"));

    try {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi
        .fn()
        .mockResolvedValueOnce(new Response(JSON.stringify({})))
        .mockResolvedValueOnce(
          new Response(
            JSON.stringify([
              { commit: { author: { date: "2026-02-09T00:10:00Z" } } },
              { commit: { author: { date: "2026-03-05T12:00:00Z" } } },
              { commit: { author: { date: "2026-03-08T12:00:00Z" } } },
              { commit: { author: { date: "2026-03-10T22:00:00Z" } } },
            ])
          )
        );
      vi.stubGlobal("fetch", mockFetch);

      const [repo] = await fetchPinnedRepoDetails(
        "testuser",
        ["test/repo"],
        "fake-token"
      );
      expect(repo.sparkline).toHaveLength(30);
      expect(repo.sparkline[0]).toBe(1);
      expect(repo.sparkline.slice(-6)).toEqual([1, 0, 0, 1, 0, 1]);
      const commitsUrl = new URL(String(mockFetch.mock.calls[1][0]));
      expect(commitsUrl.searchParams.get("since")).toBe(
        "2026-02-09T00:00:00.000Z"
      );
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      vi.useRealTimers();
    }
  });

  describe("LANGUAGE_COLORS", () => {
    it("maps TypeScript to correct color", async () => {
      const { fetchPinnedRepoDetails } = await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          description: "Test repo",
          html_url: "https://github.com/test/repo",
          stargazers_count: 100,
          forks_count: 10,
          language: "TypeScript",
        }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails("testuser", ["test/repo"], "fake-token");
      expect(result).toHaveLength(1);
      expect(result[0].primaryLanguage).toEqual({ name: "TypeScript", color: "#3178c6" });
    });

    it("handles unknown language with default color", async () => {
      const { fetchPinnedRepoDetails } = await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          description: "Test repo",
          html_url: "https://github.com/test/repo",
          stargazers_count: 100,
          forks_count: 10,
          language: "UnknownLang",
        }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails("testuser", ["test/repo"], "fake-token");
      expect(result).toHaveLength(1);
      expect(result[0].primaryLanguage).toEqual({ name: "UnknownLang", color: "#8b949e" });
    });

    it("handles null language", async () => {
      const { fetchPinnedRepoDetails } = await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({
          description: "Test repo",
          html_url: "https://github.com/test/repo",
          stargazers_count: 100,
          forks_count: 10,
          language: null,
        }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails("testuser", ["test/repo"], "fake-token");
      expect(result).toHaveLength(1);
      expect(result[0].primaryLanguage).toBeNull();
    });

    it("returns empty array for no pinned repos", async () => {
      const { fetchPinnedRepoDetails } = await import("../src/lib/pinned-repos");
      const result = await fetchPinnedRepoDetails("testuser", [], "fake-token");
      expect(result).toHaveLength(0);
    });

    it("gracefully handles 404 response", async () => {
      const { fetchPinnedRepoDetails } = await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails("testuser", ["private/repo"], "fake-token");
      expect(result).toHaveLength(0);
    });

    it("gracefully handles 403 response", async () => {
      const { fetchPinnedRepoDetails } = await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails("testuser", ["private/repo"], "fake-token");
      expect(result).toHaveLength(0);
    });
  });
});
