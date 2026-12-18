import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/contributions/daily/route";
import { getSessionWithToken } from "@/lib/get-session-token";
import { githubRequest } from "@/lib/github-request";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: vi.fn(),
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(),
}));

const DATE = "2026-11-10";

type SearchItem = { repository: { full_name: string; html_url: string } };

function commit(repo: string): SearchItem {
  return {
    repository: { full_name: repo, html_url: `https://github.com/${repo}` },
  };
}

function searchResponse(
  items: SearchItem[],
  status = 200,
  total = items.length
): Response {
  return new Response(
    JSON.stringify({
      total_count: total,
      incomplete_results: false,
      items,
    }),
    { status, headers: { "content-type": "application/json" } }
  );
}

function request(query = `date=${DATE}`): NextRequest {
  return new NextRequest(
    `http://localhost/api/metrics/contributions/daily${query ? `?${query}` : ""}`
  );
}

// The route caches results in memory per user and date. A fresh user per test
// keeps one test's cached answer from leaking into the next.
let userCount = 0;

function signIn() {
  userCount++;
  vi.mocked(getSessionWithToken).mockResolvedValue({
    session: { githubId: `gh-${userCount}`, githubLogin: "dev" },
    accessToken: "token",
  } as never);
}

describe("GET /api/metrics/contributions/daily", () => {
  beforeEach(() => {
    vi.mocked(githubRequest).mockReset();
    signIn();
  });

  describe("authentication", () => {
    it("returns 401 when there is no session", async () => {
      vi.mocked(getSessionWithToken).mockResolvedValue(null);

      const res = await GET(request());

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
      expect(githubRequest).not.toHaveBeenCalled();
    });

    it("returns 401 when the session has no GitHub login", async () => {
      vi.mocked(getSessionWithToken).mockResolvedValue({
        session: { githubId: "gh-no-login" },
        accessToken: "token",
      } as never);

      const res = await GET(request());

      expect(res.status).toBe(401);
      expect(githubRequest).not.toHaveBeenCalled();
    });
  });

  describe("date validation", () => {
    it.each([
      ["missing", ""],
      ["empty", "date="],
      ["not zero-padded", "date=2026-1-5"],
      ["a word", "date=yesterday"],
      ["a full timestamp", "date=2026-11-10T00:00:00Z"],
      ["carrying extra search qualifiers", "date=2026-11-10+repo:other/repo"],
    ])("returns 400 when the date is %s", async (_case, query) => {
      const res = await GET(request(query));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Missing or invalid date" });
      expect(githubRequest).not.toHaveBeenCalled();
    });
  });

  describe("happy path", () => {
    it("returns the day's commits grouped by repository", async () => {
      vi.mocked(githubRequest).mockResolvedValue(
        searchResponse([
          commit("dev/app"),
          commit("acme/api"),
          commit("dev/app"),
          commit("dev/app"),
          commit("acme/api"),
          commit("dev/site"),
        ])
      );

      const res = await GET(request());

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        date: DATE,
        repos: [
          { repo: "dev/app", count: 3, url: "https://github.com/dev/app" },
          { repo: "acme/api", count: 2, url: "https://github.com/acme/api" },
          { repo: "dev/site", count: 1, url: "https://github.com/dev/site" },
        ],
      });
    });

    it("searches the signed-in user's commits for that date with their token", async () => {
      vi.mocked(githubRequest).mockResolvedValue(searchResponse([]));

      await GET(request());

      expect(githubRequest).toHaveBeenCalledTimes(1);
      const [url, init] = vi.mocked(githubRequest).mock.calls[0];
      // Compare decoded parts, so the test doesn't depend on how the URL is encoded.
      const parsed = new URL(String(url));
      expect(parsed.origin + parsed.pathname).toBe(
        "https://api.github.com/search/commits"
      );
      expect(parsed.searchParams.get("q")).toBe(
        `author:dev author-date:${DATE}`
      );
      expect(parsed.searchParams.get("per_page")).toBe("100");
      expect(init).toMatchObject({
        headers: {
          Authorization: "Bearer token",
        },
      });
    });

    it("includes repositories and counts from a second search page", async () => {
      const firstPage = Array.from({ length: 100 }, () => commit("dev/app"));
      vi.mocked(githubRequest)
        .mockResolvedValueOnce(searchResponse(firstPage, 200, 102))
        .mockResolvedValueOnce(
          searchResponse([commit("dev/app"), commit("acme/api")], 200, 102)
        );

      const res = await GET(request());

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        date: DATE,
        repos: [
          { repo: "dev/app", count: 101, url: "https://github.com/dev/app" },
          { repo: "acme/api", count: 1, url: "https://github.com/acme/api" },
        ],
      });
      const [url] = vi.mocked(githubRequest).mock.calls[1];
      expect(new URL(String(url)).searchParams.get("page")).toBe("2");
    });

    it("does not cache a first page when the second page fails", async () => {
      const firstPage = Array.from({ length: 100 }, () => commit("dev/app"));
      vi.mocked(githubRequest)
        .mockResolvedValueOnce(searchResponse(firstPage, 200, 101))
        .mockResolvedValueOnce(searchResponse([], 502))
        .mockResolvedValueOnce(searchResponse(firstPage, 200, 101))
        .mockResolvedValueOnce(searchResponse([commit("acme/api")], 200, 101));

      expect((await GET(request())).status).toBe(502);
      const res = await GET(request());
      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        repos: [
          { repo: "dev/app", count: 100 },
          { repo: "acme/api", count: 1 },
        ],
      });
      expect(githubRequest).toHaveBeenCalledTimes(4);
    });

    it("returns an empty list for a day without commits", async () => {
      vi.mocked(githubRequest).mockResolvedValue(searchResponse([]));

      const res = await GET(request());

      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ date: DATE, repos: [] });
    });
  });

  describe("GitHub failures", () => {
    it("returns 502 when GitHub answers with an error status", async () => {
      vi.mocked(githubRequest).mockResolvedValue(
        new Response(JSON.stringify({ message: "Server Error" }), {
          status: 500,
        })
      );

      const res = await GET(request());

      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "GitHub API error" });
    });

    it("returns 502 when the request to GitHub fails", async () => {
      vi.mocked(githubRequest).mockRejectedValue(new TypeError("fetch failed"));

      const res = await GET(request());

      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({ error: "GitHub API error" });
    });

    it("returns 429 with Retry-After when GitHub rate-limits the request", async () => {
      const resetAt = "2026-11-10T12:30:00.000Z";
      vi.mocked(githubRequest).mockRejectedValue(
        new GitHubRateLimitError(
          {
            code: "GITHUB_RATE_LIMITED",
            message: `GitHub API rate limit reached. Data will refresh at ${resetAt}.`,
            resetAt,
            resetAtEpoch: Date.parse(resetAt) / 1000,
          },
          120
        )
      );

      const res = await GET(request());

      expect(res.status).toBe(429);
      expect(res.headers.get("Retry-After")).toBe("120");
      expect(await res.json()).toEqual({
        error: "GITHUB_RATE_LIMITED",
        message: `GitHub API rate limit reached. Data will refresh at ${resetAt}.`,
        rateLimit: { resetAt, resetAtEpoch: Date.parse(resetAt) / 1000 },
      });
    });
  });

  describe("caching", () => {
    it("serves a repeat request for the same date from the cache", async () => {
      vi.mocked(githubRequest).mockResolvedValue(
        searchResponse([commit("dev/app")])
      );

      const first = await (await GET(request())).json();
      const second = await (await GET(request())).json();

      expect(second).toEqual(first);
      expect(githubRequest).toHaveBeenCalledTimes(1);
    });

    it("fetches each date separately", async () => {
      vi.mocked(githubRequest).mockImplementation(async () =>
        searchResponse([commit("dev/app")])
      );

      await GET(request("date=2026-11-10"));
      const other = await (await GET(request("date=2026-11-11"))).json();

      expect(githubRequest).toHaveBeenCalledTimes(2);
      const secondUrl = new URL(
        String(vi.mocked(githubRequest).mock.calls[1][0])
      );
      expect(secondUrl.searchParams.get("q")).toBe(
        "author:dev author-date:2026-11-11"
      );
      expect(other.date).toBe("2026-11-11");
    });

    it("skips the cache when refresh is requested", async () => {
      vi.mocked(githubRequest)
        .mockResolvedValueOnce(searchResponse([commit("dev/app")]))
        .mockResolvedValueOnce(
          searchResponse([commit("dev/app"), commit("dev/app")])
        );

      await GET(request());
      const refreshed = await (
        await GET(request(`date=${DATE}&refresh=1`))
      ).json();

      expect(githubRequest).toHaveBeenCalledTimes(2);
      expect(refreshed.repos).toEqual([
        { repo: "dev/app", count: 2, url: "https://github.com/dev/app" },
      ]);
    });

    it("does not cache a failed request", async () => {
      vi.mocked(githubRequest)
        .mockResolvedValueOnce(new Response(null, { status: 500 }))
        .mockResolvedValueOnce(searchResponse([commit("dev/app")]));

      const failed = await GET(request());
      const retried = await GET(request());

      expect(failed.status).toBe(502);
      expect(retried.status).toBe(200);
      expect((await retried.json()).repos).toHaveLength(1);
      expect(githubRequest).toHaveBeenCalledTimes(2);
    });
  });
});
