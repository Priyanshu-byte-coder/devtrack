import "./setup";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  supabaseFrom: vi.fn(),
  fetchFn: vi.fn(),
  cacheKeys: [] as string[],
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/github-accounts", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-accounts")>();
  return {
    ...actual,
    getAccountToken: mocks.getAccountToken,
    getAllAccounts: mocks.getAllAccounts,
  };
});
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
  isSupabaseAdminAvailable: true,
}));
vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    isMetricsCacheBypassed: vi.fn(() => false),
    withMetricsCache: vi.fn(
      async (opts: { key: string }, callback: () => Promise<unknown>) => {
        mocks.cacheKeys.push(opts.key);
        return callback();
      }
    ),
  };
});
vi.stubGlobal("fetch", mocks.fetchFn);

function getRecentWeekIso(nowMs = Date.now()): string {
  const now = new Date(nowMs);
  const daysSinceMonday = (now.getUTCDay() + 6) % 7;
  const weekStartMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() - daysSinceMonday,
    0,
    0,
    0
  );
  // Clamp to Monday 00:00 UTC so mock commits stay in the current UTC week on Mondays.
  return new Date(Math.max(weekStartMs, nowMs - 86_400_000)).toISOString();
}

const RECENT_ISO = getRecentWeekIso();
const OLD_INACTIVE_ISO = "2024-01-01T00:00:00Z";

function setupSupabase(linkedLogin: string | null = "alice-work") {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users") {
      return {
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { timezone: "UTC", organizations_config: {} },
              error: null,
            }),
          }),
        }),
      };
    }
    if (table === "streak_freezes") {
      return {
        select: () => ({
          eq: () => ({
            gte: async () => ({ data: [], error: null }),
          }),
        }),
      };
    }
    if (table === "streak_milestones") {
      return {
        upsert: async () => ({ error: null }),
      };
    }
    if (table === "user_github_accounts") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              single: async () => ({
                data: linkedLogin ? { github_login: linkedLogin } : null,
                error: linkedLogin ? null : { message: "Not found" },
              }),
            }),
          }),
        }),
      };
    }
    return {
      select: () => ({
        eq: () => ({
          single: async () => ({ data: null, error: null }),
        }),
      }),
    };
  });
}

function setupGitHubFetch() {
  mocks.fetchFn.mockImplementation(async (input: RequestInfo | URL) => {
    const url = decodeURIComponent(String(input));

    if (url.includes("api.github.com/graphql")) {
      return new Response(
        JSON.stringify({
          data: {
            viewer: {
              contributionsCollection: {
                totalDiscussionContributions: 2,
                totalDiscussionCommentContributions: 3,
                totalDiscussionAnswerContributions: 1,
              },
              repositoryDiscussions: {
                pageInfo: {
                  hasNextPage: false,
                  endCursor: null,
                },
                nodes: [],
              },
              repositoryDiscussionComments: {
                pageInfo: {
                  hasPreviousPage: false,
                  startCursor: null,
                },
                nodes: [],
              },
            },
          },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.includes("/search/commits")) {
      return new Response(
        JSON.stringify({
          total_count: 2,
          incomplete_results: false,
          items: [
            {
              sha: "org-sha-1",
              html_url: "https://github.com/acme-org/api/commit/org-sha-1",
              commit: {
                author: { date: RECENT_ISO },
                message: "org commit",
              },
              repository: {
                full_name: "acme-org/api",
                html_url: "https://github.com/acme-org/api",
                description: "Org repo",
              },
            },
            {
              sha: "personal-sha-2",
              html_url: "https://github.com/alice/notes/commit/personal-sha-2",
              commit: {
                author: { date: RECENT_ISO },
                message: "personal commit",
              },
              repository: {
                full_name: "alice/notes",
                html_url: "https://github.com/alice/notes",
                description: "Personal repo",
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.includes("/search/issues")) {
      return new Response(JSON.stringify({ total_count: 0, items: [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (url.includes("/repos/acme-org/api/languages")) {
      return new Response(JSON.stringify({ TypeScript: 5000 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (url.includes("/repos/alice/notes/languages")) {
      return new Response(JSON.stringify({ Python: 9000 }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (url.includes("/repos/acme-org/api/actions/runs")) {
      return new Response(
        JSON.stringify({
          workflow_runs: [
            {
              conclusion: "success",
              name: "Org CI",
              created_at: "2026-11-20T10:00:00Z",
              updated_at: "2026-11-20T10:05:00Z",
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.includes("/repos/acme-org/api/commits")) {
      return new Response(
        JSON.stringify([{ commit: { author: { date: RECENT_ISO } } }]),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (url.includes("/user/repos")) {
      return new Response(
        JSON.stringify([
          {
            id: 1,
            name: "legacy",
            full_name: "acme-org/legacy",
            html_url: "https://github.com/acme-org/legacy",
            private: false,
            open_issues_count: 0,
            stargazers_count: 0,
            pushed_at: OLD_INACTIVE_ISO,
            updated_at: OLD_INACTIVE_ISO,
            created_at: OLD_INACTIVE_ISO,
            language: "TypeScript",
          },
          {
            id: 2,
            name: "old-personal",
            full_name: "alice/old-personal",
            html_url: "https://github.com/alice/old-personal",
            private: false,
            open_issues_count: 0,
            stargazers_count: 0,
            pushed_at: OLD_INACTIVE_ISO,
            updated_at: OLD_INACTIVE_ISO,
            created_at: OLD_INACTIVE_ISO,
            language: "Python",
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    if (/\/users\/[^/]+\/events\?/.test(url)) {
      return new Response(
        JSON.stringify([
          {
            id: "evt-1",
            type: "PushEvent",
            created_at: RECENT_ISO,
            repo: { name: "acme-org/api" },
            payload: { ref: "refs/heads/main", commits: [{ sha: "1" }] },
          },
          {
            id: "evt-2",
            type: "PushEvent",
            created_at: RECENT_ISO,
            repo: { name: "alice/notes" },
            payload: { ref: "refs/heads/main", commits: [{ sha: "2" }] },
          },
        ]),
        { status: 200, headers: { "content-type": "application/json" } }
      );
    }

    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  });
}

async function callAffectedRoutes(accountId: string) {
  const q = `?accountId=${encodeURIComponent(accountId)}`;
  const [
    streakMod,
    weeklyMod,
    languagesMod,
    consistencyMod,
    codingInsightsMod,
    productiveHoursMod,
    inactiveReposMod,
    activityMod,
    ciMod,
    repoCommitsMod,
    discussionsMod,
  ] = await Promise.all([
    import("@/app/api/metrics/streak/route"),
    import("@/app/api/metrics/weekly-summary/route"),
    import("@/app/api/metrics/languages/route"),
    import("@/app/api/metrics/consistency-score/route"),
    import("@/app/api/metrics/coding-activity-insights/route"),
    import("@/app/api/metrics/productive-hours/route"),
    import("@/app/api/metrics/inactive-repos/route"),
    import("@/app/api/metrics/activity/route"),
    import("@/app/api/metrics/ci/route"),
    import("@/app/api/metrics/repos/[owner]/[name]/commits/route"),
    import("@/app/api/metrics/discussions/route"),
  ]);

  const cases: Array<{
    name: string;
    run: () => Promise<Response>;
  }> = [
    {
      name: "streak",
      run: () =>
        streakMod.GET(
          new NextRequest(`http://localhost/api/metrics/streak${q}`)
        ),
    },
    {
      name: "weekly-summary",
      run: () =>
        weeklyMod.GET(
          new NextRequest(`http://localhost/api/metrics/weekly-summary${q}`)
        ),
    },
    {
      name: "languages",
      run: () =>
        languagesMod.GET(
          new NextRequest(`http://localhost/api/metrics/languages${q}`)
        ),
    },
    {
      name: "consistency-score",
      run: () =>
        consistencyMod.GET(
          new NextRequest(`http://localhost/api/metrics/consistency-score${q}`)
        ),
    },
    {
      name: "coding-activity-insights",
      run: () =>
        codingInsightsMod.GET(
          new NextRequest(
            `http://localhost/api/metrics/coding-activity-insights${q}`
          )
        ),
    },
    {
      name: "productive-hours",
      run: () =>
        productiveHoursMod.GET(
          new NextRequest(`http://localhost/api/metrics/productive-hours${q}`)
        ),
    },
    {
      name: "inactive-repos",
      run: () =>
        inactiveReposMod.GET(
          new NextRequest(`http://localhost/api/metrics/inactive-repos${q}`)
        ),
    },
    {
      name: "activity",
      run: () =>
        activityMod.GET(
          new NextRequest(`http://localhost/api/metrics/activity${q}`)
        ),
    },
    {
      name: "ci",
      run: () =>
        ciMod.GET(new NextRequest(`http://localhost/api/metrics/ci${q}`)),
    },
    {
      name: "repos-commits",
      run: () =>
        repoCommitsMod.GET(
          new NextRequest(
            `http://localhost/api/metrics/repos/acme-org/api/commits${q}`
          ),
          { params: Promise.resolve({ owner: "acme-org", name: "api" }) }
        ),
    },
    {
      name: "discussions",
      run: () =>
        discussionsMod.GET(
          new NextRequest(`http://localhost/api/metrics/discussions${q}`)
        ),
    },
  ];

  const out: Array<{ name: string; status: number; body: any }> = [];
  for (const c of cases) {
    const res = await c.run();
    out.push({ name: c.name, status: res.status, body: await res.json() });
  }
  return out;
}

describe("Metrics routes with AccountToggle org:<githubId>:<orgLogin>", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.cacheKeys.length = 0;

    mocks.getServerSession.mockResolvedValue({
      accessToken: "primary-token",
      githubLogin: "alice",
      githubId: "111",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-1" });
    mocks.getAccountToken.mockImplementation(async (_uid, accountId) =>
      accountId === "222" ? "linked-token" : null
    );
    mocks.getAllAccounts.mockResolvedValue([
      { githubId: "111", githubLogin: "alice", token: "primary-token" },
    ]);
    setupSupabase("alice-work");
    setupGitHubFetch();
  });

  it("returns 200 and scopes data to the selected primary-account org across all routes", async () => {
    const results = await callAffectedRoutes("org:111:acme-org");
    const byName = Object.fromEntries(results.map((r) => [r.name, r]));

    for (const r of results) {
      expect(r.status, `${r.name} returned ${r.status}`).toBe(200);
    }

    // Only acme-org/* repos should appear in org-filtered routes
    expect(byName["languages"].body.languages).toEqual([
      { name: "TypeScript", bytes: 5000, percentage: 100 },
    ]);
    expect(
      byName["inactive-repos"].body.repos.map((r: { name: string }) => r.name)
    ).toEqual(["acme-org/legacy"]);
    expect(
      byName["activity"].body.items.map((i: { repo: string }) => i.repo)
    ).toEqual(["acme-org/api"]);
    expect(byName["ci"].body.reposChecked).toBe(1);
    expect(byName["productive-hours"].body.total).toBe(1);
    expect(byName["coding-activity-insights"].body.totalActivities).toBe(1);
    expect(byName["weekly-summary"].body.repoBreakdown).toEqual([
      { repoName: "acme-org/api", commits: 1 },
    ]);

    // Weekly summary searches should append org:acme-org for PRs and Issues
    const searchUrls = mocks.fetchFn.mock.calls
      .map((call) => decodeURIComponent(String(call[0])))
      .filter((u) => u.includes("/search/issues"));
    expect(searchUrls.length).toBeGreaterThanOrEqual(2);
    for (const u of searchUrls) {
      expect(u).toContain("org:acme-org");
    }

    // Every cached route uses distinct org-scoped keys vs default account keys
    expect(mocks.cacheKeys.some((k) => k.includes("acme-org"))).toBe(true);
  });

  it("resolves linked account tokens via parsed accountId for org:<linkedGithubId>:<orgLogin>", async () => {
    const results = await callAffectedRoutes("org:222:acme-org");

    for (const r of results) {
      expect(r.status, `${r.name} returned ${r.status}`).toBe(200);
    }

    expect(mocks.getAccountToken).toHaveBeenCalledWith("user-uuid-1", "222");
    expect(mocks.getAccountToken).not.toHaveBeenCalledWith(
      "user-uuid-1",
      "org:222:acme-org"
    );

    const commitRes = mocks.fetchFn.mock.calls.find((call) =>
      String(call[0]).includes("/repos/acme-org/api/commits")
    );
    expect(commitRes).toBeDefined();
    expect(String(commitRes![0])).toContain("author=alice-work");
    expect((commitRes![1] as RequestInit).headers).toMatchObject({
      Authorization: "Bearer linked-token",
    });
  });

  it("returns 404 when the underlying accountId in org:<githubId>:<orgLogin> does not exist", async () => {
    setupSupabase(null);
    const results = await callAffectedRoutes("org:999:acme-org");

    for (const r of results) {
      expect(r.status, `${r.name} expected 404, got ${r.status}`).toBe(404);
      expect(r.body).toEqual({ error: "Account not found" });
    }
  });

  it("returns 400 across all affected routes when org: accountId is malformed", async () => {
    const results = await callAffectedRoutes("org:111:");

    for (const r of results) {
      expect(r.status, `${r.name} expected 400, got ${r.status}`).toBe(400);
      expect(r.body).toEqual({ error: "Invalid organization account ID" });
    }
  });
});
