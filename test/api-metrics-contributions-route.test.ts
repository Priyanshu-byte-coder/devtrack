import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  fetchFn: vi.fn(),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  mergeMetrics: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));
vi.mock("@/lib/supabase-admin", () => ({
  isSupabaseAdminAvailable: true,
}));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
  getAllAccounts: mocks.getAllAccounts,
  mergeMetrics: mocks.mergeMetrics,
}));

vi.stubGlobal("fetch", mocks.fetchFn);

const SESSION = {
  githubId: "gh-100",
  githubLogin: "alice",
  accessToken: "tok-alice",
};
const USER = { id: "user-uuid-100" };

function makeRequest(url: string): NextRequest {
  return new NextRequest(url, { method: "GET" });
}

describe("GET /api/metrics/contributions — date bounds", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    mocks.getServerSession.mockResolvedValue(SESSION);
    mocks.resolveAppUser.mockResolvedValue(USER);
    mocks.getAccountToken.mockResolvedValue("tok-linked");

    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "users") {
        const chain = {
          eq: () => chain,
          single: vi.fn().mockResolvedValue({
            data: { organizations_config: {} },
            error: null,
          }),
        };
        return { select: () => chain };
      }

      if (table === "user_github_accounts") {
        const chain = {
          eq: () => chain,
          single: vi.fn().mockResolvedValue({
            data: { github_login: "alice-work" },
            error: null,
          }),
        };
        return { select: () => chain };
      }

      throw new Error(`Unexpected table: ${table}`);
    });

    mocks.fetchFn.mockResolvedValue({
      ok: true,
      json: async () => ({
        total_count: 2,
        items: [
          {
            sha: "commit-in-range",
            html_url:
              "https://github.com/alice-work/app/commit/commit-in-range",
            commit: {
              author: { date: "2026-10-05T12:00:00Z" },
              message: "in range",
            },
            repository: { full_name: "alice-work/app" },
          },
          {
            sha: "commit-after-to",
            html_url:
              "https://github.com/alice-work/app/commit/commit-after-to",
            commit: {
              author: { date: "2026-10-20T12:00:00Z" },
              message: "after to",
            },
            repository: { full_name: "alice-work/app" },
          },
        ],
      }),
    });
  });

  it.each([
    ["from=2024-01-01&to=2024-12-30", 365],
    ["from=2024-01-01&to=2024-12-31", 366],
    ["from=2024-01-01&to=2025-12-31", 731],
    ["days=731", 365],
  ])("returns the correct inclusive length for %s", async (query, days) => {
    const { GET } = await import("@/app/api/metrics/contributions/route");
    const res = await GET(
      makeRequest(`http://localhost/api/metrics/contributions?${query}`)
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ days });
  });

  it("rejects one day beyond the custom picker limit before fetching", async () => {
    const { GET } = await import("@/app/api/metrics/contributions/route");
    const res = await GET(
      makeRequest(
        "http://localhost/api/metrics/contributions?from=2024-01-01&to=2026-01-01"
      )
    );
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid date range" });
    expect(mocks.fetchFn).not.toHaveBeenCalled();
  });

  it("excludes commits after `to` for a linked secondary account", async () => {
    const { GET } = await import("@/app/api/metrics/contributions/route");
    const req = makeRequest(
      "http://localhost/api/metrics/contributions?from=2026-10-01&to=2026-10-10&accountId=gh-200&timezone=UTC"
    );

    const res = await GET(req);
    expect(res.status).toBe(200);

    const body = (await res.json()) as {
      total: number;
      commits: Array<{ sha: string }>;
    };

    expect(body.commits.map((c) => c.sha)).toEqual(["commit-in-range"]);
    expect(body.total).toBe(1);
  });

  it.each([
    { repoCount: 7, expectedCount: 7, endDay: "07" },
    { repoCount: 101, expectedCount: 100, endDay: "08" },
  ])(
    "caches languages for $expectedCount of $repoCount linked-account repositories",
    async ({ repoCount, expectedCount, endDay }) => {
      const repos = Array.from({ length: repoCount }, (_, i) => `repo-${i}`);
      const queries: string[][] = [];
      mocks.fetchFn.mockImplementation(async (url, init) => {
        const requestUrl = new URL(String(url));
        if (requestUrl.pathname === "/graphql") {
          const { query } = JSON.parse(init.body) as { query: string };
          expect(new Headers(init.headers).get("authorization")).toBe(
            "Bearer tok-linked"
          );
          const names = Array.from(
            query.matchAll(/name: "(repo-\d+)"/g),
            (match) => match[1]
          );
          queries.push(names);
          return Response.json({
            data: Object.fromEntries(
              names.map((_, i) => [
                `r${i}`,
                { languages: { nodes: [{ name: "TypeScript" }] } },
              ])
            ),
          });
        }
        const start =
          (Number(requestUrl.searchParams.get("page") ?? 1) - 1) * 100;
        return Response.json({
          total_count: repoCount,
          items: repos.slice(start, start + 100).map((name) => ({
            sha: name,
            html_url: `https://github.com/alice-work/${name}/commit/${name}`,
            commit: {
              author: { date: "2024-01-02T12:00:00Z" },
              message: "commit",
            },
            repository: { full_name: `Alice-Work/${name}` },
          })),
        });
      });

      const { GET } = await import("@/app/api/metrics/contributions/route");
      const url = `http://localhost/api/metrics/contributions?from=2024-01-01&to=2024-01-${endDay}&accountId=gh-200`;
      const plain = await GET(makeRequest(url));
      expect(plain.status).toBe(200);
      expect(await plain.json()).not.toHaveProperty("repoLanguages");
      expect(queries).toHaveLength(0);

      const withLanguages = makeRequest(`${url}&includeRepoLanguages=1`);
      const first = await GET(withLanguages);
      expect(first.status).toBe(200);
      const body = await first.json();
      expect(body).toMatchObject({
        total: repoCount,
        repoLanguages: Object.fromEntries(
          repos
            .slice(0, expectedCount)
            .map((name) => [`alice-work/${name}`, ["TypeScript"]])
        ),
      });
      expect(Object.keys(body.repoLanguages)).toHaveLength(expectedCount);
      expect(queries).toHaveLength(Math.ceil(expectedCount / 25));
      expect(queries.flat()).toEqual(repos.slice(0, expectedCount));

      const cached = await GET(makeRequest(withLanguages.url));
      expect(cached.status).toBe(200);
      expect(await cached.json()).toEqual(body);
      expect(queries).toHaveLength(Math.ceil(expectedCount / 25));
    }
  );
});

describe("GET /api/metrics/contributions — edgeHours", () => {
  it("counts before-9am (05–08) and after-9pm (21–04) commits without changing timeBlocks", async () => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue(SESSION);
    mocks.resolveAppUser.mockResolvedValue(USER);
    mocks.supabaseFrom.mockImplementation(() => {
      const chain = {
        eq: () => chain,
        single: vi.fn().mockResolvedValue({
          data: { organizations_config: {} },
          error: null,
        }),
      };
      return { select: () => chain };
    });
    const commit = (sha: string, hour: string) => ({
      sha,
      html_url: `https://github.com/alice/app/commit/${sha}`,
      commit: { author: { date: `2026-10-05T${hour}:30:00Z` }, message: sha },
      repository: { full_name: "alice/app" },
    });
    mocks.fetchFn.mockResolvedValue({
      ok: true,
      json: async () => ({
        total_count: 4,
        items: [
          commit("c05", "05"),
          commit("c09", "09"),
          commit("c21", "21"),
          commit("c03", "03"),
        ],
      }),
    });

    const { GET } = await import("@/app/api/metrics/contributions/route");
    const res = await GET(
      makeRequest(
        "http://localhost/api/metrics/contributions?from=2026-10-01&to=2026-10-10&timezone=UTC"
      )
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      edgeHours?: { before9am: number; after9pm: number };
      timeBlocks: {
        morning: number;
        afternoon: number;
        evening: number;
        night: number;
      };
    };

    expect(body.edgeHours).toEqual({ before9am: 1, after9pm: 2 });
    // Existing buckets keep their 6/12/18/22 boundaries for other consumers.
    expect(body.timeBlocks).toEqual({
      morning: 1,
      afternoon: 0,
      evening: 1,
      night: 2,
    });
  });
});

describe("preset contribution calendar boundaries", () => {
  it.each([
    ["Asia/Kolkata", "2026-12-24T20:00:00Z", "2026-12-18T19:00:00Z", "2026-12-19", "2026-12-18T18:00:00Z"],
    ["America/Los_Angeles", "2026-12-24T20:00:00Z", "2026-12-18T08:30:00Z", "2026-12-18", "2026-12-18T07:30:00Z"],
  ])("filters preset dates in %s", async (zone, now, included, day, excluded) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(now));
    const search = await import("@/lib/github-search");
    const collect = vi.spyOn(search, "collectAuthorCommits").mockResolvedValue({
      complete: true, total: 2,
      items: [included, excluded].map((date, i) => ({
        sha: String(i), html_url: "https://github.com/a/b",
        commit: { author: { date }, message: "test" },
        repository: { full_name: "a/b" },
      })),
    });
    try {
      mocks.getServerSession.mockResolvedValue(SESSION);
      mocks.resolveAppUser.mockResolvedValue(USER);
      mocks.supabaseFrom.mockImplementation(() => {
        const chain = { eq: () => chain, single: async () => ({ data: { organizations_config: {} }, error: null }) };
        return { select: () => chain };
      });
      const { GET } = await import("@/app/api/metrics/contributions/route");
      const response = await GET(makeRequest(`http://localhost/api/metrics/contributions?days=7&timezone=${zone}&refresh=true`));
      expect(response.status).toBe(200);
      const body = await response.json();
      expect(body.data).toEqual({ [day]: 1 });
      expect(body.total).toBe(1);
      expect(collect).toHaveBeenCalled();
    } finally {
      collect.mockRestore();
      vi.useRealTimers();
    }
  });
});
