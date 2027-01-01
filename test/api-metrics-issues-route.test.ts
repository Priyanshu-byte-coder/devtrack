import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/issues/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  supabaseFrom: vi.fn(),
  fetchFn: vi.fn(),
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
  getAllAccounts: mocks.getAllAccounts,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: true,
}));

interface AccountFixture {
  items: Array<{
    state: "open" | "closed";
    created_at: string;
    closed_at: string | null;
    repository_url: string;
  }>;
  thisMonth: number;
  lastMonth: number;
  totalCount?: number;
}

function jsonResponse(
  body: unknown,
  status = 200,
  headers?: Record<string, string>
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  });
}

function makeRequest(
  query = "",
  headers?: Record<string, string>
): NextRequest {
  const suffix = query ? `?${query}` : "";
  return new NextRequest(`http://localhost/api/metrics/issues${suffix}`, {
    headers,
  });
}

function mockSupabaseConfig(
  orgsConfig: Record<string, boolean> | null = {},
  options: { throwOnSelect?: boolean; linkedLogin?: string } = {}
) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: options.throwOnSelect
              ? vi.fn().mockRejectedValue(new Error("DB error"))
              : vi.fn().mockResolvedValue({
                  data:
                    orgsConfig === null
                      ? null
                      : { organizations_config: orgsConfig },
                  error: null,
                }),
          }),
        }),
      };
    }
    if (table === "user_github_accounts") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: options.linkedLogin
                  ? { github_login: options.linkedLogin }
                  : null,
                error: null,
              }),
            }),
          }),
        }),
      };
    }
    return {};
  });
}

function installAccountFetchMock(
  fixturesByToken: Record<
    string,
    | AccountFixture
    | { status: number; headers?: Record<string, string>; body?: unknown }
  >
) {
  mocks.fetchFn.mockImplementation(
    async (rawUrl: string, init?: RequestInit) => {
      const url = String(rawUrl);
      const authHeader = new Headers(init?.headers).get("authorization") ?? "";
      const token = authHeader.replace(/^Bearer\s+/i, "");
      const fixture = fixturesByToken[token];
      if (!fixture) {
        return jsonResponse({ message: "Unexpected token" }, 500);
      }
      if ("status" in fixture) {
        return jsonResponse(
          fixture.body ?? { message: `Error ${fixture.status}` },
          fixture.status,
          fixture.headers
        );
      }

      if (url.includes("per_page=100")) {
        return jsonResponse({
          items: fixture.items,
          total_count: fixture.totalCount ?? fixture.items.length,
          incomplete_results: false,
        });
      }
      // Last month uses a bounded `..` range; this month uses `created:>=`
      if (url.includes("..")) {
        return jsonResponse({ total_count: fixture.lastMonth });
      }
      return jsonResponse({ total_count: fixture.thisMonth });
    }
  );
}

describe("GET /api/metrics/issues", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (
      globalThis as { metricsMemoryCache?: Map<string, unknown> }
    ).metricsMemoryCache?.clear();

    vi.stubGlobal("fetch", mocks.fetchFn);

    mocks.getServerSession.mockResolvedValue({
      accessToken: "tok-primary",
      githubId: "gh-1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });
    mocks.getAccountToken.mockResolvedValue("tok-linked");
    mocks.getAllAccounts.mockResolvedValue([
      { githubId: "gh-1", githubLogin: "alice", token: "tok-primary" },
      { githubId: "gh-2", githubLogin: "alice-work", token: "tok-work" },
    ]);
    mockSupabaseConfig({});
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("returns 401 when unauthenticated or session is missing token/login", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);
    const res1 = await GET(makeRequest("accountId=combined"));
    expect(res1.status).toBe(401);

    mocks.getServerSession.mockResolvedValueOnce({
      accessToken: "tok",
      githubLogin: "alice",
      error: "TokenRevoked",
    });
    const res2 = await GET(makeRequest("accountId=combined"));
    expect(res2.status).toBe(401);
    expect(await res2.json()).toEqual({ error: "token_expired" });
  });

  it("returns 401 in combined mode when resolveAppUser returns null", async () => {
    mocks.resolveAppUser.mockResolvedValueOnce(null);

    const res = await GET(makeRequest("accountId=combined"));

    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.getAllAccounts).not.toHaveBeenCalled();
  });

  it("applies excludedOrgs from organizations_config to every linked account in combined mode", async () => {
    mockSupabaseConfig({
      "zeta-org": false,
      "alpha-org": false,
      "kept-org": true,
    });
    installAccountFetchMock({
      "tok-primary": { items: [], thisMonth: 1, lastMonth: 0 },
      "tok-work": { items: [], thisMonth: 2, lastMonth: 1 },
    });

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(200);

    const calledUrls = mocks.fetchFn.mock.calls.map(([u]) => String(u));
    expect(calledUrls).toHaveLength(6);
    for (const url of calledUrls) {
      expect(url).toContain("+-org:alpha-org+-org:zeta-org");
      expect(url).not.toContain("kept-org");
    }
  });

  it("degrades gracefully to [] when loading organizations_config throws", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockSupabaseConfig(null, { throwOnSelect: true });
    installAccountFetchMock({
      "tok-primary": {
        items: [
          {
            state: "open",
            created_at: "2026-11-20T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/alice/app",
          },
        ],
        thisMonth: 1,
        lastMonth: 0,
      },
      "tok-work": { items: [], thisMonth: 0, lastMonth: 0 },
    });

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      opened: 1,
      closed: 0,
      currentlyOpen: 1,
      avgCloseTimeDays: 0,
      trend: 1,
      mostActiveRepo: "alice/app",
    });
    consoleSpy.mockRestore();
  });

  it("merges currentlyOpen, trend, weighted avgCloseTimeDays, and mostActiveRepo across 3 accounts without leaking internal fields", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { githubId: "gh-1", githubLogin: "alice", token: "tok-1" },
      { githubId: "gh-2", githubLogin: "alice-work", token: "tok-2" },
      { githubId: "gh-3", githubLogin: "alice-oss", token: "tok-3" },
    ]);

    installAccountFetchMock({
      // Account 1: 3 opened, 1 closed (1.2d -> individually 1d), 2 open, trend +2, top repo-a (2)
      "tok-1": {
        items: [
          {
            state: "closed",
            created_at: "2026-11-01T00:00:00Z",
            closed_at: "2026-11-02T04:48:00Z", // 1.2 days
            repository_url: "https://api.github.com/repos/o/repo-a",
          },
          {
            state: "open",
            created_at: "2026-11-05T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/o/repo-a",
          },
          {
            state: "open",
            created_at: "2026-11-06T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/o/shared",
          },
        ],
        thisMonth: 3,
        lastMonth: 1,
      },
      // Account 2: 2 opened, 1 closed (1.4d -> individually 1d), 1 open, trend -3, shared (1) & repo-b (1)
      "tok-2": {
        items: [
          {
            state: "closed",
            created_at: "2026-11-01T00:00:00Z",
            closed_at: "2026-11-02T09:36:00Z", // 1.4 days
            repository_url: "https://api.github.com/repos/o/shared",
          },
          {
            state: "open",
            created_at: "2026-11-07T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/o/repo-b",
          },
        ],
        thisMonth: 1,
        lastMonth: 4,
      },
      // Account 3: 2 opened, 1 closed (2.4d -> individually 2d), 1 open, trend +4, shared (1) & repo-c (1)
      "tok-3": {
        items: [
          {
            state: "closed",
            created_at: "2026-11-01T00:00:00Z",
            closed_at: "2026-11-03T09:36:00Z", // 2.4 days
            repository_url: "https://api.github.com/repos/o/shared",
          },
          {
            state: "open",
            created_at: "2026-11-08T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/o/repo-c",
          },
        ],
        thisMonth: 4,
        lastMonth: 0,
      },
    });

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(200);
    const body = await res.json();

    // True weighted avgCloseTimeDays = round((1.2 + 1.4 + 2.4) / 3) = round(1.67) = 2
    // True mostActiveRepo = "o/shared" (1 + 1 + 1 = 3 vs o/repo-a = 2)
    expect(body).toEqual({
      opened: 7,
      closed: 3,
      currentlyOpen: 4,
      avgCloseTimeDays: 2,
      trend: 3, // +2 + (-3) + 4
      mostActiveRepo: "o/shared",
    });
    expect(Object.keys(body).sort()).toEqual([
      "avgCloseTimeDays",
      "closed",
      "currentlyOpen",
      "mostActiveRepo",
      "opened",
      "trend",
    ]);
  });

  it("handles zero closed issues and empty first account mostActiveRepo", async () => {
    installAccountFetchMock({
      "tok-primary": { items: [], thisMonth: 0, lastMonth: 2 },
      "tok-work": {
        items: [
          {
            state: "open",
            created_at: "2026-11-10T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/work/service",
          },
        ],
        thisMonth: 1,
        lastMonth: 0,
      },
    });

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      opened: 1,
      closed: 0,
      currentlyOpen: 1,
      avgCloseTimeDays: 0,
      trend: -1,
      mostActiveRepo: "work/service",
    });
  });

  it("returns 200 with surviving accounts on partial failure", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { githubId: "gh-1", githubLogin: "alice", token: "tok-1" },
      { githubId: "gh-2", githubLogin: "alice-work", token: "tok-2" },
      { githubId: "gh-3", githubLogin: "alice-oss", token: "tok-3" },
    ]);

    installAccountFetchMock({
      "tok-1": { status: 401 },
      "tok-2": {
        items: [
          {
            state: "open",
            created_at: "2026-11-10T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/work/api",
          },
        ],
        thisMonth: 2,
        lastMonth: 1,
      },
      "tok-3": {
        items: [
          {
            state: "closed",
            created_at: "2026-11-01T00:00:00Z",
            closed_at: "2026-11-05T00:00:00Z",
            repository_url: "https://api.github.com/repos/oss/cli",
          },
        ],
        thisMonth: 1,
        lastMonth: 3,
      },
    });

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      opened: 2,
      closed: 1,
      currentlyOpen: 1,
      avgCloseTimeDays: 4,
      trend: -1,
      mostActiveRepo: "work/api",
      complete: false,
      partialReason: "Issue metrics loaded for 2 of 3 linked accounts",
    });
  });

  it("returns 401 token_expired when all accounts fail with 401 or mixed 500 + 401", async () => {
    installAccountFetchMock({
      "tok-primary": { status: 401 },
      "tok-work": { status: 401 },
    });
    const resAll401 = await GET(makeRequest("accountId=combined"));
    expect(resAll401.status).toBe(401);
    expect(await resAll401.json()).toEqual({ error: "token_expired" });

    (
      globalThis as { metricsMemoryCache?: Map<string, unknown> }
    ).metricsMemoryCache?.clear();
    installAccountFetchMock({
      "tok-primary": { status: 500 },
      "tok-work": { status: 401 },
    });
    const resMixed = await GET(makeRequest("accountId=combined"));
    expect(resMixed.status).toBe(401);
    expect(await resMixed.json()).toEqual({ error: "token_expired" });
  });

  it("returns 429 rate-limit response when all accounts fail with 429 or mixed 500/401 + 429", async () => {
    const resetEpoch = Math.floor(Date.now() / 1000) + 120;
    installAccountFetchMock({
      "tok-primary": { status: 500 },
      "tok-work": {
        status: 429,
        headers: {
          "x-ratelimit-remaining": "0",
          "x-ratelimit-reset": String(resetEpoch),
        },
      },
    });

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    const body = await res.json();
    expect(body.error).toBe("GITHUB_RATE_LIMITED");
  });

  it("returns 502 All accounts failed when all accounts fail with 500", async () => {
    installAccountFetchMock({
      "tok-primary": { status: 500 },
      "tok-work": { status: 502 },
    });

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "All accounts failed" });
  });

  it("returns 502 when getAllAccounts rejects", async () => {
    mocks.getAllAccounts.mockRejectedValueOnce(new Error("DB offline"));

    const res = await GET(makeRequest("accountId=combined"));
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: "GitHub API error" });
  });

  it("caches per-account data across single/combined modes, sorts excludedOrgs in keys, and honors bypass", async () => {
    mockSupabaseConfig({ "b-org": false, "a-org": false });
    installAccountFetchMock({
      "tok-primary": {
        items: [
          {
            state: "open",
            created_at: "2026-11-10T00:00:00Z",
            closed_at: null,
            repository_url: "https://api.github.com/repos/alice/app",
          },
        ],
        thisMonth: 1,
        lastMonth: 0,
      },
      "tok-work": {
        items: [
          {
            state: "closed",
            created_at: "2026-11-01T00:00:00Z",
            closed_at: "2026-11-03T00:00:00Z",
            repository_url: "https://api.github.com/repos/work/lib",
          },
        ],
        thisMonth: 2,
        lastMonth: 1,
      },
    });

    // 1. Single-account request populates primary account cache
    const singleRes = await GET(makeRequest());
    expect(singleRes.status).toBe(200);
    expect(mocks.fetchFn).toHaveBeenCalledTimes(3);

    // 2. Combined request with different organizations_config key order reuses primary cache
    mockSupabaseConfig({ "a-org": false, "b-org": false });
    const combinedRes1 = await GET(makeRequest("accountId=combined"));
    expect(combinedRes1.status).toBe(200);
    // Only the linked account (3 calls) should hit fetch
    expect(mocks.fetchFn).toHaveBeenCalledTimes(6);

    // 3. Repeated combined request hits both caches (0 new fetch calls)
    const combinedRes2 = await GET(makeRequest("accountId=combined"));
    expect(combinedRes2.status).toBe(200);
    expect(mocks.fetchFn).toHaveBeenCalledTimes(6);

    // 4. Refresh bypasses cache for all accounts
    const refreshRes = await GET(
      makeRequest("accountId=combined&refresh=true")
    );
    expect(refreshRes.status).toBe(200);
    expect(mocks.fetchFn).toHaveBeenCalledTimes(12);

    // 5. Header bypass also bypasses cache for all accounts
    const headerBypassRes = await GET(
      makeRequest("accountId=combined", { "x-devtrack-cache-bypass": "1" })
    );
    expect(headerBypassRes.status).toBe(200);
    expect(mocks.fetchFn).toHaveBeenCalledTimes(18);
  });

  it.each([
    "org:123",
    "org:combined:myorg",
    "org::myorg",
    "org:123:",
    "org:123:my/org",
    "org:123:a:b",
    " org:123 ",
  ])("returns 400 for malformed org accountId %s", async (badAccountId) => {
    const res = await GET(
      makeRequest(`accountId=${encodeURIComponent(badAccountId)}`)
    );

    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({
      error: "Invalid organization account ID",
    });
    expect(mocks.resolveAppUser).not.toHaveBeenCalled();
    expect(mocks.getAccountToken).not.toHaveBeenCalled();
    expect(mocks.fetchFn).not.toHaveBeenCalled();
  });

  it("returns 404 when a well-formed org accountId targets an unknown account", async () => {
    mocks.getAccountToken.mockResolvedValueOnce(null);

    const res = await GET(makeRequest("accountId=org:456:myorg"));

    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "Account not found" });
    expect(mocks.getAccountToken).toHaveBeenCalledWith("user-uuid-1", "456");
    expect(mocks.fetchFn).not.toHaveBeenCalled();
  });

  it("scopes issues to the specified org for primary and linked org: accountIds", async () => {
    mockSupabaseConfig(
      { "excluded-org": false },
      { linkedLogin: "alice-work" }
    );
    installAccountFetchMock({
      "tok-primary": { items: [], thisMonth: 2, lastMonth: 1 },
      "tok-linked": { items: [], thisMonth: 3, lastMonth: 0 },
    });

    const primaryOrgRes = await GET(makeRequest("accountId=org:gh-1:my-org"));
    expect(primaryOrgRes.status).toBe(200);

    const linkedOrgRes = await GET(makeRequest("accountId=org:gh-2:work-org"));
    expect(linkedOrgRes.status).toBe(200);

    const calledUrls = mocks.fetchFn.mock.calls.map(([u]) => String(u));
    expect(calledUrls.slice(0, 3).every((u) => u.includes("+org:my-org"))).toBe(
      true
    );
    expect(
      calledUrls.slice(0, 3).every((u) => !u.includes("-org:excluded-org"))
    ).toBe(true);
    expect(
      calledUrls.slice(3, 6).every((u) => u.includes("+org:work-org"))
    ).toBe(true);
  });
});
