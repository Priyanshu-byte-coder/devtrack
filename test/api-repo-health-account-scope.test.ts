import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  collectAuthorCommits: vi.fn(),
  githubGraphQL: vi.fn(),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  resolveAppUser: vi.fn(),
  from: vi.fn(),
  cacheKeys: [] as string[],
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/github-search", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-search")>()),
  collectAuthorCommits: mocks.collectAuthorCommits,
}));
vi.mock("@/lib/github-fetch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-fetch")>()),
  githubGraphQL: mocks.githubGraphQL,
}));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
  getAllAccounts: mocks.getAllAccounts,
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.from },
  isSupabaseAdminAvailable: true,
}));
vi.mock("@/lib/metrics-cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/metrics-cache")>()),
  withMetricsCache: (opts: { key: string }, fn: () => Promise<unknown>) => {
    mocks.cacheKeys.push(opts.key);
    return fn();
  },
}));

import { GET } from "@/app/api/metrics/repo-health/route";

const recent = new Date().toISOString();
const commit = (repo: string) => ({
  sha: Math.random().toString(36),
  commit: { author: { date: recent } },
  repository: { full_name: repo, html_url: `https://github.com/${repo}` },
});
const timeline = (...repos: string[]) => ({
  items: repos.map(commit),
  total_count: repos.length,
  complete: true,
});

/** Supabase stub: users.organizations_config and user_github_accounts. */
function stubSupabase(opts: {
  excluded?: Record<string, boolean>;
  linkedLogin?: string | null;
}) {
  mocks.from.mockImplementation((table: string) => {
    const result =
      table === "users"
        ? { data: { organizations_config: opts.excluded ?? {} } }
        : {
            data: opts.linkedLogin ? { github_login: opts.linkedLogin } : null,
          };
    const chain = {
      select: () => chain,
      eq: () => chain,
      single: async () => result,
    };
    return chain;
  });
}

const req = (qs = "") =>
  new NextRequest(`http://localhost/api/metrics/repo-health?days=30${qs}`);

beforeEach(() => {
  vi.clearAllMocks();
  mocks.cacheKeys.length = 0;
  mocks.getServerSession.mockResolvedValue({
    accessToken: "primary-token",
    githubId: "1",
    githubLogin: "primary",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid" });
  stubSupabase({ linkedLogin: "work-account" });
  mocks.githubGraphQL.mockResolvedValue({
    repository: {
      issues: { totalCount: 0 },
      recentPrs: {
        nodes: [],
        pageInfo: { hasNextPage: false, endCursor: null },
      },
      mergedPrs: { nodes: [] },
      defaultBranchRef: {
        target: {
          window: { totalCount: 3 },
          latest: { nodes: [{ committedDate: recent }] },
        },
      },
    },
  });
});

const scoredRepos = async (res: Response) =>
  ((await res.json()) as { repos: { repo: string }[] }).repos.map(
    (r) => r.repo
  );

describe("GET /api/metrics/repo-health account scope", () => {
  it("uses the primary account when no accountId is given", async () => {
    mocks.collectAuthorCommits.mockResolvedValue(timeline("primary/app"));

    const res = await GET(req());

    expect(res.status).toBe(200);
    expect(await scoredRepos(res)).toEqual(["primary/app"]);
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      "primary",
      expect.any(String),
      "primary-token"
    );
    expect(mocks.getAccountToken).not.toHaveBeenCalled();
  });

  it("scores the linked account's repos with that account's token", async () => {
    mocks.getAccountToken.mockResolvedValue("work-token");
    mocks.collectAuthorCommits.mockImplementation(async (login: string) =>
      login === "work-account"
        ? timeline("acme/private-api", "acme/private-api")
        : timeline("primary/app")
    );

    const res = await GET(req("&accountId=2"));

    expect(res.status).toBe(200);
    expect(await scoredRepos(res)).toEqual(["acme/private-api"]);
    expect(mocks.getAccountToken).toHaveBeenCalledWith("user-uuid", "2");
    expect(mocks.collectAuthorCommits).toHaveBeenCalledWith(
      "work-account",
      expect.any(String),
      "work-token"
    );
    // Signals for a private repo must be read with the token that can see it.
    expect(mocks.githubGraphQL).toHaveBeenCalledWith(
      expect.any(String),
      "work-token",
      expect.objectContaining({ owner: "acme", name: "private-api" })
    );
  });

  it("returns 404 for an account the user has not linked", async () => {
    mocks.getAccountToken.mockResolvedValue(null);

    const res = await GET(req("&accountId=999"));

    expect(res.status).toBe(404);
    expect(mocks.collectAuthorCommits).not.toHaveBeenCalled();
  });

  it("keeps only the selected organization's repos for an org: view", async () => {
    mocks.collectAuthorCommits.mockResolvedValue(
      timeline("acme-org/web", "primary/app", "primary/app")
    );

    const res = await GET(req("&accountId=org:1:acme-org"));

    expect(res.status).toBe(200);
    expect(await scoredRepos(res)).toEqual(["acme-org/web"]);
  });

  it("rejects a malformed org: accountId", async () => {
    const res = await GET(req("&accountId=org:1"));
    expect(res.status).toBe(400);
  });

  it("merges every account for the combined view", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { token: "primary-token", githubId: "1", githubLogin: "primary" },
      { token: "work-token", githubId: "2", githubLogin: "work-account" },
    ]);
    mocks.collectAuthorCommits.mockImplementation(async (login: string) =>
      login === "work-account"
        ? timeline("acme/private-api")
        : timeline("primary/app")
    );

    const res = await GET(req("&accountId=combined"));

    expect(res.status).toBe(200);
    expect((await scoredRepos(res)).sort()).toEqual([
      "acme/private-api",
      "primary/app",
    ]);
  });

  it("drops organizations switched off in settings", async () => {
    stubSupabase({ excluded: { "hidden-org": false } });
    mocks.collectAuthorCommits.mockResolvedValue(
      timeline("hidden-org/secret", "hidden-org/secret", "primary/app")
    );

    const res = await GET(req());

    expect(await scoredRepos(res)).toEqual(["primary/app"]);
  });

  it("caches each account view under its own key", async () => {
    mocks.getAccountToken.mockResolvedValue("work-token");
    mocks.collectAuthorCommits.mockResolvedValue(timeline("primary/app"));

    await GET(req());
    await GET(req("&accountId=2"));

    expect(mocks.cacheKeys).toHaveLength(2);
    expect(mocks.cacheKeys[0]).not.toBe(mocks.cacheKeys[1]);
  });

  it("ranks repositories across all accounts before applying the top-six limit", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { token: "primary-token", githubId: "1", githubLogin: "primary" },
      { token: "work-token", githubId: "2", githubLogin: "work-account" },
    ]);

    const sharedRepo = "acme/shared";

    const primaryRepos = Array.from({ length: 6 }, (_, index) =>
      Array.from({ length: 15 - index }, () => `primary/repo-${index + 1}`)
    ).flat();

    const linkedRepos = Array.from({ length: 6 }, (_, index) =>
      Array.from({ length: 15 - index }, () => `work/repo-${index + 1}`)
    ).flat();

    const primaryTimeline = timeline(
      ...primaryRepos,
      ...Array.from({ length: 9 }, () => sharedRepo)
    );
    const linkedTimeline = timeline(
      ...linkedRepos,
      ...Array.from({ length: 8 }, () => sharedRepo)
    );

    mocks.collectAuthorCommits.mockImplementation(async (login: string) =>
      login === "work-account" ? linkedTimeline : primaryTimeline
    );

    const res = await GET(req("&accountId=combined"));

    expect(res.status).toBe(200);
    const repos = await scoredRepos(res);
    expect(repos).toHaveLength(6);
    expect(repos[0]).toBe(sharedRepo);

    // Preserve the token of the account with more commits in this repo.
    expect(mocks.githubGraphQL).toHaveBeenCalledWith(
      expect.any(String),
      "primary-token",
      expect.objectContaining({ owner: "acme", name: "shared" })
    );
    // Preserve the cap on repository health-signal requests.
    expect(mocks.githubGraphQL).toHaveBeenCalledTimes(6);
  });

  it("includes contributions from an account where a shared repo falls outside its top six", async () => {
    mocks.getAllAccounts.mockResolvedValue([
      { token: "primary-token", githubId: "1", githubLogin: "primary" },
      { token: "work-token", githubId: "2", githubLogin: "work-account" },
    ]);

    const sharedRepo = "acme/shared";
    const primaryRepos = Array.from({ length: 6 }, (_, index) =>
      Array.from({ length: 12 - index }, () => `primary/repo-${index + 1}`)
    ).flat();

    mocks.collectAuthorCommits.mockImplementation(async (login: string) =>
      login === "work-account"
        ? timeline(...Array.from({ length: 8 }, () => sharedRepo))
        : timeline(
            ...primaryRepos,
            ...Array.from({ length: 5 }, () => sharedRepo)
          )
    );

    const res = await GET(req("&accountId=combined"));

    expect(res.status).toBe(200);
    expect(await scoredRepos(res)).toEqual([
      sharedRepo,
      "primary/repo-1",
      "primary/repo-2",
      "primary/repo-3",
      "primary/repo-4",
      "primary/repo-5",
    ]);
    expect(mocks.githubGraphQL).toHaveBeenCalledWith(
      expect.any(String),
      "work-token",
      expect.objectContaining({ owner: "acme", name: "shared" })
    );
    expect(mocks.githubGraphQL).toHaveBeenCalledTimes(6);
  });

  it("still limits the primary account to its six most active repositories", async () => {
    const repos = Array.from({ length: 7 }, (_, index) =>
      Array.from({ length: index + 1 }, () => `primary/repo-${index + 1}`)
    ).flat();
    mocks.collectAuthorCommits.mockResolvedValue(timeline(...repos));

    const res = await GET(req());

    expect(res.status).toBe(200);
    expect(await scoredRepos(res)).toEqual([
      "primary/repo-7",
      "primary/repo-6",
      "primary/repo-5",
      "primary/repo-4",
      "primary/repo-3",
      "primary/repo-2",
    ]);
    expect(mocks.githubGraphQL).toHaveBeenCalledTimes(6);
    expect(mocks.getAllAccounts).not.toHaveBeenCalled();
  });
});
