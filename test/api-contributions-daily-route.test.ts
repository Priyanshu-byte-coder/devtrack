import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/contributions/daily/route";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  resolveAppUser: vi.fn(),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  accountRow: vi.fn(),
  githubRequest: vi.fn(),
  metricsCacheKey: vi.fn(),
  withMetricsCache: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
  getAllAccounts: mocks.getAllAccounts,
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));
vi.mock("@/lib/github", () => ({ GITHUB_API: "https://api.github.com" }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({ eq: () => ({ single: mocks.accountRow }) }),
      }),
    }),
  },
}));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn(() => false),
  METRICS_CACHE_TTL_SECONDS: { contributions: 300 },
  metricsCacheKey: mocks.metricsCacheKey,
  withMetricsCache: mocks.withMetricsCache,
}));

const session = {
  accessToken: "primary-token",
  githubLogin: "octocat",
  githubId: "gh-primary",
};

function request(query = "") {
  return new NextRequest(
    `http://localhost/api/metrics/contributions/daily${query}`
  );
}

function json(body: unknown, status = 200) {
  return new Response(
    JSON.stringify(
      typeof body === "object" &&
        body !== null &&
        "items" in body &&
        Array.isArray(body.items)
        ? { total_count: body.items.length, ...body }
        : body
    ),
    {
      status,
      headers: { "content-type": "application/json" },
    }
  );
}

function commit(repo: string) {
  return {
    repository: {
      full_name: repo,
      html_url: `https://github.com/${repo}`,
    },
  };
}

describe("GET /api/metrics/contributions/daily", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getSessionWithToken.mockResolvedValue({
      session,
      accessToken: "primary-token",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-1" });
    mocks.getAccountToken.mockResolvedValue("linked-token");
    mocks.getAllAccounts.mockResolvedValue([
      {
        githubId: "gh-primary",
        githubLogin: "octocat",
        token: "primary-token",
      },
      {
        githubId: "gh-work",
        githubLogin: "octocat-work",
        token: "linked-token",
      },
    ]);
    mocks.accountRow.mockResolvedValue({
      data: { github_login: "octocat-work" },
      error: null,
    });
    mocks.metricsCacheKey.mockImplementation(
      (_user: string, _endpoint: string, params: Record<string, unknown>) =>
        JSON.stringify(params)
    );
    mocks.withMetricsCache.mockImplementation(
      async (_options: unknown, load: () => Promise<unknown>) => load()
    );
    mocks.githubRequest.mockResolvedValue(
      json({ items: [commit("octocat/repo")] })
    );
  });

  it("returns 401 without an authenticated account", async () => {
    mocks.getSessionWithToken.mockResolvedValue(null);

    const response = await GET(request("?date=2026-12-01"));

    expect(response.status).toBe(401);
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it.each([
    ["Asia/Kolkata", "2026-06-18", "2026-06-17T18:30:00Z..2026-06-18T18:29:59Z"],
    ["America/New_York", "2026-03-08", "2026-03-08T05:00:00Z..2026-03-09T03:59:59Z"],
    ["America/New_York", "2026-11-01", "2026-11-01T04:00:00Z..2026-11-02T04:59:59Z"],
    ["America/Santiago", "2026-09-06", "2026-09-06T04:00:00Z..2026-09-07T02:59:59Z"],
  ])("uses the local day in %s for %s", async (timezone, date, range) => {
    const response = await GET(
      request(`?date=${date}&timezone=${encodeURIComponent(timezone)}`)
    );

    expect(response.status).toBe(200);
    const [url] = mocks.githubRequest.mock.calls[0];
    expect(new URL(url).searchParams.get("q")).toBe(
      `author:octocat author-date:${range}`
    );
    expect(mocks.metricsCacheKey).toHaveBeenCalledWith(
      "gh-primary",
      "contributions",
      expect.objectContaining({ date, timezone })
    );
  });

  it("keeps UTC as the default and scopes each time zone's cache entry", async () => {
    await GET(request("?date=2026-06-18"));
    const [url] = mocks.githubRequest.mock.calls[0];
    expect(new URL(url).searchParams.get("q")).toBe(
      "author:octocat author-date:2026-06-18"
    );
    await GET(request("?date=2026-06-18&timezone=Asia%2FKolkata"));
    const keys = mocks.metricsCacheKey.mock.results.map((result) => result.value);
    expect(keys[0]).not.toBe(keys[1]);
  });

  it.each([
    "?date=2026-06-18&timezone=Not%2FAZone",
    "?date=2026-02-30",
  ])("rejects invalid calendar inputs before querying GitHub: %s", async (query) => {
    const response = await GET(request(query));
    expect(response.status).toBe(400);
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("does not query GitHub for a skipped civil day", async () => {
    const response = await GET(
      request("?date=2011-12-30&timezone=Pacific%2FApia")
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ date: "2011-12-30", repos: [] });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("uses the selected linked account's token and login", async () => {
    const response = await GET(request("?date=2026-12-01&accountId=gh-work"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      date: "2026-12-01",
      repos: [
        {
          repo: "octocat/repo",
          count: 1,
          url: "https://github.com/octocat/repo",
        },
      ],
    });
    expect(mocks.getAccountToken).toHaveBeenCalledWith("app-user-1", "gh-work");
    const [url, init] = mocks.githubRequest.mock.calls[0];
    expect(url).toContain("author%3Aoctocat-work");
    expect(new Headers(init.headers).get("Authorization")).toBe(
      "Bearer linked-token"
    );
    expect(mocks.metricsCacheKey).toHaveBeenCalledWith(
      "gh-primary",
      "contributions",
      expect.objectContaining({ accountId: "gh-work", date: "2026-12-01" })
    );
  });

  it("limits an organization selection to repositories in that organization", async () => {
    mocks.githubRequest.mockResolvedValue(
      json({ items: [commit("acme/api"), commit("octocat/personal")] })
    );

    const response = await GET(
      request("?date=2026-12-01&accountId=org:gh-primary:acme")
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      date: "2026-12-01",
      repos: [
        { repo: "acme/api", count: 1, url: "https://github.com/acme/api" },
      ],
    });
    expect(mocks.getAccountToken).not.toHaveBeenCalled();
    expect(mocks.metricsCacheKey).toHaveBeenCalledWith(
      "gh-primary",
      "contributions",
      expect.objectContaining({ accountId: "gh-primary", orgName: "acme" })
    );
  });

  it("rejects malformed organization account identifiers", async () => {
    const response = await GET(
      request("?date=2026-12-01&accountId=org:missing-org")
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: "Invalid organization account ID",
    });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("does not fall back to the primary account when a linked account is missing", async () => {
    mocks.getAccountToken.mockResolvedValue(null);

    const response = await GET(
      request("?date=2026-12-01&accountId=gh-missing")
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toEqual({ error: "Account not found" });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("combines daily repositories from all selected accounts", async () => {
    const requestedTokens: string[] = [];
    mocks.githubRequest.mockImplementation(
      async (_url: string, init: RequestInit) => {
        requestedTokens.push(
          new Headers(init.headers).get("Authorization") ?? ""
        );
        return json({ items: [commit("shared/repo")] });
      }
    );

    const response = await GET(request("?date=2026-12-01&accountId=combined"));

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      date: "2026-12-01",
      repos: [
        {
          repo: "shared/repo",
          count: 2,
          url: "https://github.com/shared/repo",
        },
      ],
    });
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(requestedTokens.sort()).toEqual([
      "Bearer linked-token",
      "Bearer primary-token",
    ]);
  });
});
