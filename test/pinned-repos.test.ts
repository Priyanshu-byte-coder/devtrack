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
        "fake-token",
        "owner"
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

  it.each(["complete", "later failure", "page cap"])(
    "reads pinned commit pages without losing collected counts (%s)",
    async (mode) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-03-10T23:30:00Z"));
      const latest = { commit: { author: { date: "2026-03-10T10:00:00Z" } } };
      const earlier = { commit: { author: { date: "2026-02-09T10:00:00Z" } } };
      const link =
        '<https://api.github.com/repositories/123/commits?page=2>; rel="next"';
      try {
        const { fetchPinnedRepoDetails } =
          await import("../src/lib/pinned-repos");
        const mockFetch = vi.fn(async (url: string) => {
          const parsed = new URL(url);
          if (!parsed.pathname.endsWith("/commits")) return Response.json({});
          const page = Number(parsed.searchParams.get("page") ?? "1");
          if (page === 1) {
            return Response.json(
              Array.from({ length: 100 }, () => latest),
              { headers: { link } }
            );
          }
          if (mode === "later failure") throw new Error("Page two timed out");
          return Response.json(
            [earlier],
            mode === "page cap" ? { headers: { link } } : undefined
          );
        });
        vi.stubGlobal("fetch", mockFetch);

        const [repo] = await fetchPinnedRepoDetails(
          "testuser",
          ["test/repo"],
          "fake-token",
          "owner"
        );
        expect(repo.sparkline[0]).toBe(
          mode === "later failure" ? 0 : mode === "page cap" ? 4 : 1
        );
        expect(repo.sparkline[29]).toBe(100);
        expect(mockFetch).toHaveBeenCalledTimes(mode === "page cap" ? 6 : 3);
        const secondUrl = new URL(mockFetch.mock.calls[2][0]);
        expect(secondUrl.pathname).toBe("/repos/test/repo/commits");
        expect(secondUrl.searchParams.get("author")).toBe("testuser");
        expect(secondUrl.searchParams.get("since")).toBe(
          "2026-02-09T00:00:00.000Z"
        );
        expect(secondUrl.searchParams.get("page")).toBe("2");
      } finally {
        vi.unstubAllGlobals();
        vi.useRealTimers();
      }
    }
  );

  describe("LANGUAGE_COLORS", () => {
    it("maps TypeScript to correct color", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            description: "Test repo",
            html_url: "https://github.com/test/repo",
            stargazers_count: 100,
            forks_count: 10,
            language: "TypeScript",
          }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["test/repo"],
        "fake-token",
        "owner"
      );
      expect(result).toHaveLength(1);
      expect(result[0].primaryLanguage).toEqual({
        name: "TypeScript",
        color: "#3178c6",
      });
    });

    it("handles unknown language with default color", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            description: "Test repo",
            html_url: "https://github.com/test/repo",
            stargazers_count: 100,
            forks_count: 10,
            language: "UnknownLang",
          }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["test/repo"],
        "fake-token",
        "owner"
      );
      expect(result).toHaveLength(1);
      expect(result[0].primaryLanguage).toEqual({
        name: "UnknownLang",
        color: "#8b949e",
      });
    });

    it("handles null language", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: true,
        json: () =>
          Promise.resolve({
            description: "Test repo",
            html_url: "https://github.com/test/repo",
            stargazers_count: 100,
            forks_count: 10,
            language: null,
          }),
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["test/repo"],
        "fake-token",
        "owner"
      );
      expect(result).toHaveLength(1);
      expect(result[0].primaryLanguage).toBeNull();
    });

    it("returns empty array for no pinned repos", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const result = await fetchPinnedRepoDetails(
        "testuser",
        [],
        "fake-token",
        "owner"
      );
      expect(result).toHaveLength(0);
    });

    it("gracefully handles 404 response", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["private/repo"],
        "fake-token",
        "owner"
      );
      expect(result).toHaveLength(0);
    });

    it("gracefully handles 403 response", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi.fn().mockResolvedValue({
        ok: false,
        status: 403,
      });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["private/repo"],
        "fake-token",
        "owner"
      );
      expect(result).toHaveLength(0);
    });
  });

  describe("public profile lookups", () => {
    const repoResponse = (extra: Record<string, unknown>) => ({
      ok: true,
      json: () =>
        Promise.resolve({
          description: "secret plans",
          html_url: "https://github.com/acme/repo",
          stargazers_count: 1,
          forks_count: 0,
          language: "Go",
          ...extra,
        }),
    });

    it("drops a repo GitHub reports as private, without fetching its commits", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi
        .fn()
        .mockResolvedValue(
          repoResponse({ private: true, visibility: "private" })
        );
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["acme/repo"],
        "server-token",
        "public"
      );
      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("drops a repo whose visibility GitHub didn't report", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      vi.stubGlobal("fetch", vi.fn().mockResolvedValue(repoResponse({})));

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["acme/repo"],
        "server-token",
        "public"
      );
      expect(result).toEqual([]);
    });

    it("keeps a public repo, with its commit sparkline", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const today = new Date().toISOString().slice(0, 10);
      const mockFetch = vi
        .fn()
        .mockResolvedValueOnce(
          repoResponse({ private: false, visibility: "public" })
        )
        .mockResolvedValueOnce({
          ok: true,
          json: () =>
            Promise.resolve([
              { commit: { author: { date: `${today}T10:00:00Z` } } },
              { commit: { author: { date: `${today}T12:00:00Z` } } },
            ]),
        });
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["acme/repo"],
        "server-token",
        "public"
      );
      expect(result.map((r) => r.name)).toEqual(["acme/repo"]);
      expect(result[0].sparkline).toHaveLength(30);
      expect(result[0].sparkline.at(-1)).toBe(2);
    });

    it("drops an internal repo even though it isn't marked private", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi
        .fn()
        .mockResolvedValue(
          repoResponse({ private: false, visibility: "internal" })
        );
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["acme/repo"],
        "server-token",
        "public"
      );
      expect(result).toEqual([]);
      expect(mockFetch).toHaveBeenCalledTimes(1);
    });

    it("asks anonymously when there is no token", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi
        .fn()
        .mockResolvedValue(
          repoResponse({ private: false, visibility: "public" })
        );
      vi.stubGlobal("fetch", mockFetch);

      await fetchPinnedRepoDetails("testuser", ["acme/repo"], "", "public");
      for (const [, init] of mockFetch.mock.calls)
        expect(new Headers(init?.headers).has("authorization")).toBe(false);
    });

    it("still shows the owner their own private pins", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(repoResponse({ private: true }))
      );

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["acme/repo"],
        "user-token",
        "owner"
      );
      expect(result).toHaveLength(1);
    });

    it("never requests a malformed pin saved before validation existed", async () => {
      const { fetchPinnedRepoDetails } =
        await import("../src/lib/pinned-repos");
      const mockFetch = vi
        .fn()
        .mockResolvedValue(repoResponse({ private: false }));
      vi.stubGlobal("fetch", mockFetch);

      const result = await fetchPinnedRepoDetails(
        "testuser",
        ["../installation/repositories", "acme/repo/extra", "acme"],
        "server-token",
        "public"
      );
      expect(result).toEqual([]);
      expect(mockFetch).not.toHaveBeenCalled();
    });
  });

  describe("isValidRepoFullName", () => {
    it("accepts owner/name and rejects everything else", async () => {
      const { isValidRepoFullName } = await import("../src/lib/pinned-repos");
      for (const ok of [
        "octocat/hello-world",
        "a/b",
        "my-org/repo.js",
        "x/_.-",
      ])
        expect(isValidRepoFullName(ok), ok).toBe(true);
      for (const bad of [
        "",
        "octocat",
        "/repo",
        "octocat/",
        "a/b/c",
        "a/..",
        "a/.",
        "-bad/x",
        "a/b c",
        "a/b%2F..",
        7,
        null,
      ])
        expect(isValidRepoFullName(bad), String(bad)).toBe(false);
    });
  });
});
