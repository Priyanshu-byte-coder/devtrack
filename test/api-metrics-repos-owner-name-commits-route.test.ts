import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/repos/[owner]/[name]/commits/route";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAccountToken: vi.fn(),
  githubRequest: vi.fn(),
  accountRow: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({ authOptions: {} }));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
}));

vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

vi.mock("@/lib/github", () => ({ GITHUB_API: "https://api.github.com" }));

// Only the account-login lookup reaches Supabase; the token lookup is mocked
// through getAccountToken above.
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: () => ({ single: mocks.accountRow }),
        }),
      }),
    }),
  },
}));

const session = {
  accessToken: "session-token",
  githubLogin: "octocat",
  githubId: "gh-1",
};

const params = { params: Promise.resolve({ owner: "acme", name: "app" }) };

function request(query = "") {
  return new NextRequest(
    `http://localhost/api/metrics/repos/acme/app/commits${query}`
  );
}

function json(
  body: unknown,
  status = 200,
  headers: Record<string, string> = {}
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function commits(dates: string[]) {
  return {
    body: dates.map((date) => ({ commit: { author: { date } } })),
  };
}

describe("GET /api/metrics/repos/[owner]/[name]/commits", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue(session);
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.getAccountToken.mockResolvedValue("account-token");
    mocks.accountRow.mockResolvedValue({
      data: { github_login: "octocat-work" },
      error: null,
    });
    mocks.githubRequest.mockResolvedValue(json(commits([]).body));
  });

  it("returns 401 without a session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const res = await GET(request(), params);

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it("returns 401 when the session has no GitHub access token", async () => {
    mocks.getServerSession.mockResolvedValue({
      ...session,
      accessToken: undefined,
    });

    const res = await GET(request(), params);

    expect(res.status).toBe(401);
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it.each([
    ["acme", ".."],
    ["..", "app"],
    [".", "app"],
    ["acme", "app/../../../user"],
    ["acme", "app#"],
    ["acme", "app?per_page=1"],
    ["acme", "%2e%2e"],
    ["acme", "my app"],
    ["acme", ""],
    ["acme", "a".repeat(101)],
  ])("refuses %j/%j without calling GitHub", async (owner, name) => {
    const res = await GET(request(), {
      params: Promise.resolve({ owner, name }),
    });

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid repository name" });
    expect(mocks.githubRequest).not.toHaveBeenCalled();
  });

  it.each([
    ["octocat", "Hello-World"],
    ["octocat", ".github"],
    ["octocat", "linux-2.6_fork"],
    // Enterprise Managed Users have an underscore in their login.
    ["jane_acme", "app"],
    // Some early accounts end in a hyphen.
    ["old-login-", "app"],
  ])("accepts the real GitHub name %s/%s", async (owner, name) => {
    const res = await GET(request(), {
      params: Promise.resolve({ owner, name }),
    });

    expect(res.status).toBe(200);
    const url = new URL(mocks.githubRequest.mock.calls[0][0]);
    expect(url.pathname).toBe(`/repos/${owner}/${name}/commits`);
  });

  it("groups the commit dates into a heatmap", async () => {
    mocks.githubRequest.mockResolvedValue(
      json(
        commits([
          "2026-11-20T10:00:00Z",
          "2026-11-20T18:30:00Z",
          "2026-11-19T09:00:00Z",
        ]).body
      )
    );

    const res = await GET(request(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body).toEqual({
      heatmapData: { "2026-11-20": 2, "2026-11-19": 1 },
      timestamps: [
        "2026-11-20T10:00:00Z",
        "2026-11-20T18:30:00Z",
        "2026-11-19T09:00:00Z",
      ],
    });
  });

  it("asks GitHub for this user's last 90 days in the requested repo", async () => {
    await GET(request(), params);

    expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
    const [url, init] = mocks.githubRequest.mock.calls[0];
    expect(url).toContain("https://api.github.com/repos/acme/app/commits");
    expect(url).toContain("author=octocat");
    expect(url).toContain("per_page=100");
    expect(url).toMatch(/since=\d{4}-\d{2}-\d{2}T/);
    expect(init).toMatchObject({
      cache: "no-store",
      headers: { Authorization: "Bearer session-token" },
    });
  });

  it.each([403, 429])(
    "passes a GitHub %i response through instead of crashing",
    async (status) => {
      mocks.githubRequest.mockResolvedValue(
        json({ message: "API rate limit exceeded" }, status)
      );

      const res = await GET(request(), params);

      expect(res.status).toBe(status);
      expect(await res.json()).toEqual({ error: "GitHub API error" });
    }
  );

  it("returns 429 with Retry-After when githubRequest throws GitHubRateLimitError", async () => {
    const resetAt = new Date(Date.now() + 120_000);
    mocks.githubRequest.mockRejectedValue(
      new GitHubRateLimitError(resetAt, 45)
    );

    const res = await GET(request(), params);

    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("45");
    expect(await res.json()).toMatchObject({
      error: "GITHUB_RATE_LIMITED",
      rateLimit: {
        resetAt: resetAt.toISOString(),
        resetAtEpoch: Math.ceil(resetAt.getTime() / 1000),
      },
    });
  });

  it("returns 502 when githubRequest throws an unexpected error", async () => {
    mocks.githubRequest.mockRejectedValue(new Error("Network timeout"));

    const res = await GET(request(), params);

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
  });

  it("uses the linked account's token and login when accountId is given", async () => {
    mocks.accountRow.mockResolvedValue({
      data: { github_login: "octocat-work" },
      error: null,
    });

    await GET(request("?accountId=gh-2"), params);

    expect(mocks.resolveAppUser).toHaveBeenCalledWith("gh-1", "octocat");
    expect(mocks.getAccountToken).toHaveBeenCalledWith("user-1", "gh-2");
    const [url, init] = mocks.githubRequest.mock.calls[0];
    expect(url).toContain("author=octocat-work");
    expect(init).toMatchObject({
      headers: { Authorization: "Bearer account-token" },
    });
  });

  it("still answers when the Supabase login lookup fails", async () => {
    mocks.accountRow.mockResolvedValue({
      data: null,
      error: { message: "connection refused" },
    });

    const res = await GET(request("?accountId=gh-2"), params);

    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ heatmapData: {}, timestamps: [] });
    // Falls back to the signed-in user's login while keeping the account token.
    const [url, init] = mocks.githubRequest.mock.calls[0];
    expect(url).toContain("author=octocat");
    expect(init).toMatchObject({
      headers: { Authorization: "Bearer account-token" },
    });
  });

  it("ignores the linked-account lookup for combined or own accountId", async () => {
    await GET(request("?accountId=combined"), params);

    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.getAccountToken).not.toHaveBeenCalled();
    expect(mocks.accountRow).not.toHaveBeenCalled();
    const [, init] = mocks.githubRequest.mock.calls[0];
    expect(init).toMatchObject({
      headers: { Authorization: "Bearer session-token" },
    });
  });

  it("paginates past 100 commits using the trusted API URL instead of the Link URL", async () => {
    const page1Dates = Array.from({ length: 100 }, (_, i) =>
      i < 50 ? "2026-11-20T10:00:00Z" : "2026-11-19T12:00:00Z"
    );
    const page2Dates = Array.from({ length: 35 }, (_, i) =>
      i < 10 ? "2026-11-19T08:00:00Z" : "2026-11-18T15:00:00Z"
    );

    mocks.githubRequest
      .mockResolvedValueOnce(
        json(commits(page1Dates).body, 200, {
          Link: '<https://evil.example/steal-token?page=99>; rel="next"',
        })
      )
      .mockResolvedValueOnce(json(commits(page2Dates).body, 200));

    const res = await GET(request(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(mocks.githubRequest.mock.calls[0][0]).toContain(
      "https://api.github.com/repos/acme/app/commits?"
    );
    expect(
      new URL(mocks.githubRequest.mock.calls[0][0]).searchParams.has("page")
    ).toBe(false);
    const page2Url = new URL(mocks.githubRequest.mock.calls[1][0]);
    expect(page2Url.origin).toBe("https://api.github.com");
    expect(page2Url.pathname).toBe("/repos/acme/app/commits");
    expect(page2Url.searchParams.get("page")).toBe("2");
    expect(page2Url.searchParams.get("author")).toBe("octocat");
    expect(page2Url.searchParams.get("per_page")).toBe("100");
    expect(body.timestamps).toHaveLength(135);
    expect(body.heatmapData).toEqual({
      "2026-11-20": 50,
      "2026-11-19": 60,
      "2026-11-18": 25,
    });
  });

  it("stops paginating at 5 pages even when rel=next keeps appearing", async () => {
    const fullPage = Array.from({ length: 100 }, () => "2026-11-20T10:00:00Z");
    mocks.githubRequest.mockImplementation(async () =>
      json(commits(fullPage).body, 200, {
        Link: '<https://api.github.com/repos/acme/app/commits?page=next>; rel="next"',
      })
    );

    const res = await GET(request(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(5);
    expect(
      mocks.githubRequest.mock.calls
        .slice(1)
        .map(([u]) => new URL(String(u)).searchParams.get("page"))
    ).toEqual(["2", "3", "4", "5"]);
    expect(body.timestamps).toHaveLength(500);
    expect(body.heatmapData).toEqual({ "2026-11-20": 500 });
  });

  it("retains earlier commits when a later page returns a non-OK status", async () => {
    const page1Dates = Array.from(
      { length: 100 },
      () => "2026-11-20T10:00:00Z"
    );
    mocks.githubRequest
      .mockResolvedValueOnce(
        json(commits(page1Dates).body, 200, {
          Link: '<https://api.github.com/repos/acme/app/commits?page=2>; rel="next"',
        })
      )
      .mockResolvedValueOnce(json({ message: "Server error" }, 500));

    const res = await GET(request(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(body.timestamps).toHaveLength(100);
    expect(body.heatmapData).toEqual({ "2026-11-20": 100 });
  });

  it("retains earlier commits when a later page throws", async () => {
    const page1Dates = Array.from(
      { length: 100 },
      () => "2026-11-20T10:00:00Z"
    );
    mocks.githubRequest
      .mockResolvedValueOnce(
        json(commits(page1Dates).body, 200, {
          Link: '<https://api.github.com/repos/acme/app/commits?page=2>; rel="next"',
        })
      )
      .mockRejectedValueOnce(new Error("Network timeout"));

    const res = await GET(request(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(body.timestamps).toHaveLength(100);
    expect(body.heatmapData).toEqual({ "2026-11-20": 100 });
  });

  it("stops after a short page even if Link header advertises rel=next", async () => {
    const shortPage = ["2026-11-20T10:00:00Z", "2026-11-19T10:00:00Z"];
    mocks.githubRequest.mockResolvedValueOnce(
      json(commits(shortPage).body, 200, {
        Link: '<https://api.github.com/repos/acme/app/commits?page=2>; rel="next"',
      })
    );

    const res = await GET(request(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(1);
    expect(body.timestamps).toEqual(shortPage);
  });

  it("returns 502 when page 1 returns a non-array JSON payload", async () => {
    mocks.githubRequest.mockResolvedValueOnce(json({ message: "unexpected" }));

    const res = await GET(request(), params);

    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
  });

  it("retains earlier commits when a later page returns a non-array JSON payload", async () => {
    const page1Dates = Array.from(
      { length: 100 },
      () => "2026-11-20T10:00:00Z"
    );
    mocks.githubRequest
      .mockResolvedValueOnce(
        json(commits(page1Dates).body, 200, {
          Link: '<https://api.github.com/repos/acme/app/commits?page=2>; rel="next"',
        })
      )
      .mockResolvedValueOnce(json({ message: "unexpected" }));

    const res = await GET(request(), params);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(body.timestamps).toHaveLength(100);
  });
});
