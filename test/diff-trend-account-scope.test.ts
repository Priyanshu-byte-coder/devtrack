import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/diff-trend/route";
import { getServerSession } from "@/lib/server-session";
import { diffTrendWeekStarts } from "@/lib/diff-trend";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  resolveGitHubAccountCredentials,
  type ResolvedGitHubCredentials,
} from "@/lib/resolve-metrics-account";
import { getAllAccounts } from "@/lib/github-accounts";

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

vi.mock("@/lib/resolve-metrics-account", () => ({
  resolveGitHubAccountCredentials: vi.fn(),
}));

vi.mock("@/lib/github-accounts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-accounts")>()),
  getAllAccounts: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({
            data: {
              organizations_config: {},
            },
          }),
        }),
      }),
    }),
  },
}));

const NOW = new Date("2026-11-13T12:00:00Z");

type RepoFixture = {
  repo: string;
  additions: number;
  deletions: number;
  status?: number;
};

let sessionCount = 0;

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "content-type": "application/json",
    },
  });
}

function request(accountId?: string) {
  const url = new URL("http://localhost/api/metrics/diff-trend");

  if (accountId !== undefined) {
    url.searchParams.set("accountId", accountId);
  }

  return new NextRequest(url);
}

describe("Diff Trend account scoping", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  let primary: ResolvedGitHubCredentials;
  let linked: ResolvedGitHubCredentials;

  let primaryRepos: RepoFixture[];
  let linkedRepos: RepoFixture[];

  beforeEach(() => {
    vi.clearAllMocks();

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(NOW);

    // A fresh account identity prevents cache leakage between tests.
    sessionCount++;

    primary = {
      token: `primary-token-${sessionCount}`,
      githubLogin: "primary",
      githubId: String(111110 + sessionCount),
    };

    linked = {
      token: `linked-token-${sessionCount}`,
      githubLogin: "linked",
      githubId: "222222",
    };

    vi.mocked(getServerSession).mockResolvedValue({
      accessToken: primary.token,
      githubLogin: primary.githubLogin,
      githubId: primary.githubId,
    } as never);

    vi.mocked(resolveAppUser).mockResolvedValue({
      id: "app-user-1",
    });

    vi.mocked(resolveGitHubAccountCredentials).mockResolvedValue(linked);

    vi.mocked(getAllAccounts).mockResolvedValue([primary, linked]);

    primaryRepos = [
      {
        repo: "primary/project",
        additions: 500,
        deletions: 100,
      },
    ];

    linkedRepos = [
      {
        repo: "linked/project",
        additions: 800,
        deletions: 200,
      },
    ];

    fetchMock = vi.fn(
      async (input: string | URL | Request, init?: RequestInit) => {
        const url = String(input);
        const headers = new Headers(init?.headers);
        const authorization = headers.get("Authorization");

        const isLinked = authorization === `Bearer ${linked.token}`;

        const isPrimary = authorization === `Bearer ${primary.token}`;

        if (!isLinked && !isPrimary) {
          throw new Error("Unexpected GitHub credentials");
        }

        const login = isLinked ? linked.githubLogin : primary.githubLogin;

        const repos = isLinked ? linkedRepos : primaryRepos;

        if (url.includes("/search/commits")) {
          const items = repos.map(({ repo }) => ({
            repository: {
              full_name: repo,
            },
            commit: {
              author: {
                date: "2026-11-10T10:00:00Z",
              },
            },
          }));

          return json({
            total_count: items.length,
            items,
          });
        }

        const match = url.match(
          /\/repos\/([^/]+)\/([^/]+)\/stats\/contributors$/
        );

        if (match) {
          const repoName = `${match[1]}/${match[2]}`;

          const repo = repos.find((item) => item.repo === repoName);

          if (!repo) {
            return json({ message: "Not Found" }, 404);
          }

          if (repo.status === 401) {
            return json({ message: "Bad credentials" }, 401);
          }

          if (repo.status === 202) {
            return json({}, 202);
          }

          return json([
            {
              author: { login },
              weeks: [
                {
                  w: diffTrendWeekStarts(new Date()).at(-1)!,
                  a: repo.additions,
                  d: repo.deletions,
                  c: 1,
                },
              ],
            },
          ]);
        }

        throw new Error(`Unexpected fetch: ${url}`);
      }
    );

    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("returns line statistics for the selected linked account", async () => {
    const response = await GET(request(linked.githubId));

    const body = await response.json();

    expect(response.status).toBe(200);

    expect(body.repos).toEqual(["linked/project"]);

    expect(body.weeks.at(-1)).toMatchObject({
      additions: 800,
      deletions: 200,
    });

    expect(resolveGitHubAccountCredentials).toHaveBeenCalledWith(
      "app-user-1",
      linked.githubId,
      primary
    );
  });

  it("uses primary credentials when the primary account is explicitly selected", async () => {
    const response = await GET(request(primary.githubId));

    const body = await response.json();

    expect(response.status).toBe(200);

    expect(body.repos).toEqual(["primary/project"]);

    expect(body.weeks.at(-1)).toMatchObject({
      additions: 500,
      deletions: 100,
    });

    expect(resolveGitHubAccountCredentials).not.toHaveBeenCalled();
  });

  it("combines weekly statistics from primary and linked accounts", async () => {
    primaryRepos.push({
      repo: "acme/shared",
      additions: 30,
      deletions: 10,
    });

    linkedRepos.push({
      repo: "acme/shared",
      additions: 40,
      deletions: 15,
    });

    const response = await GET(request("combined"));
    const body = await response.json();

    expect(response.status).toBe(200);

    expect(body.weeks).toHaveLength(12);

    expect(body.weeks.at(-1)).toMatchObject({
      additions: 1370,
      deletions: 325,
    });

    expect([...body.repos].sort()).toEqual([
      "acme/shared",
      "linked/project",
      "primary/project",
    ]);

    expect(getAllAccounts).toHaveBeenCalledWith(primary, "app-user-1");
  });

  it("keeps combined statistics to 12 weeks when cached accounts span a Sunday rollover", async () => {
    vi.setSystemTime(new Date("2026-12-26T23:59:00Z"));

    // Populate the primary account cache before the Sunday rollover.
    const primaryResponse = await GET(request());
    expect(primaryResponse.status).toBe(200);

    const primaryBody = await primaryResponse.json();
    expect(primaryBody.weeks).toHaveLength(12);
    expect(primaryBody.weeks[0].weekStart).toBe("2026-10-04");

    // The primary cache is still valid, but the linked account is fetched
    // using the new Sunday-based window.
    vi.setSystemTime(new Date("2026-12-27T00:01:00Z"));

    const combinedResponse = await GET(request("combined"));
    const combinedBody = await combinedResponse.json();

    expect(combinedResponse.status).toBe(200);
    expect(combinedBody.weeks).toHaveLength(12);
    expect(combinedBody.weeks[0].weekStart).toBe("2026-10-11");
    expect(combinedBody.weeks.at(-1).weekStart).toBe("2026-12-27");
  });

  it("filters repositories for an organization-scoped linked account", async () => {
    linkedRepos.push({
      repo: "acme/project",
      additions: 90,
      deletions: 20,
    });

    const unscopedResponse = await GET(request(linked.githubId));

    const unscopedBody = await unscopedResponse.json();

    expect(unscopedResponse.status).toBe(200);

    expect(unscopedBody.weeks.at(-1)).toMatchObject({
      additions: 890,
      deletions: 220,
    });

    const response = await GET(request(`org:${linked.githubId}:ACME`));

    const body = await response.json();

    expect(response.status).toBe(200);

    expect(body.repos).toEqual(["acme/project"]);

    expect(body.weeks.at(-1)).toMatchObject({
      additions: 90,
      deletions: 20,
    });
  });

  it("returns 404 for an account that cannot be resolved for the current user", async () => {
    vi.mocked(resolveGitHubAccountCredentials).mockResolvedValueOnce(null);

    const response = await GET(request("999999"));
    const body = await response.json();

    expect(response.status).toBe(404);

    expect(body).toEqual({
      error: "Account not found",
    });

    expect(resolveGitHubAccountCredentials).toHaveBeenCalledWith(
      "app-user-1",
      "999999",
      primary
    );

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rejects malformed organization account parameters", async () => {
    const response = await GET(request(`org:${linked.githubId}`));

    expect(response.status).toBe(400);

    expect(fetchMock).not.toHaveBeenCalled();

    expect(resolveGitHubAccountCredentials).not.toHaveBeenCalled();
  });

  it("keeps primary and linked account caches isolated", async () => {
    const primaryResponse = await GET(request());
    const primaryBody = await primaryResponse.json();

    expect(primaryResponse.status).toBe(200);

    expect(primaryBody.weeks.at(-1)).toMatchObject({
      additions: 500,
      deletions: 100,
    });

    const linkedResponse = await GET(request(linked.githubId));

    const linkedBody = await linkedResponse.json();

    expect(linkedResponse.status).toBe(200);

    expect(linkedBody.weeks.at(-1)).toMatchObject({
      additions: 800,
      deletions: 200,
    });

    const callsBefore = fetchMock.mock.calls.length;

    const cachedResponse = await GET(request());
    const cachedBody = await cachedResponse.json();

    expect(cachedResponse.status).toBe(200);

    expect(cachedBody).toEqual(primaryBody);

    expect(fetchMock).toHaveBeenCalledTimes(callsBefore);
  });

  it("keeps primary statistics when a linked account token is revoked", async () => {
    linkedRepos[0].status = 401;

    const response = await GET(request("combined"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.repos).toEqual(["primary/project"]);
    expect(body.weeks.at(-1)).toMatchObject({
      additions: 500,
      deletions: 100,
    });
  });

  it("keeps available combined statistics while another account is computing", async () => {
    linkedRepos[0].status = 202;

    const response = await GET(request("combined"));
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.repos).toEqual(["primary/project"]);
    expect(body.weeks.at(-1)).toMatchObject({
      additions: 500,
      deletions: 100,
    });
  });

  it("returns a computing response when all combined accounts are computing", async () => {
    primaryRepos[0].status = 202;
    linkedRepos[0].status = 202;

    const response = await GET(request("combined"));

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual({ computing: true });
  });

  it("preserves the auth error when all combined account tokens are revoked", async () => {
    primaryRepos[0].status = 401;
    linkedRepos[0].status = 401;

    const response = await GET(request("combined"));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "token_expired" });
  });

  it("preserves the auth error for an explicitly selected revoked account", async () => {
    linkedRepos[0].status = 401;

    const response = await GET(request(linked.githubId));

    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "token_expired" });
  });
});
