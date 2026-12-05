import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
  collectAuthorCommits: vi.fn(),
  collectGitHubSearch: vi.fn(),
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
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: mocks.getAccountToken,
  getAllAccounts: mocks.getAllAccounts,
}));
vi.mock("@/lib/github-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-search")>();
  return {
    ...actual,
    collectAuthorCommits: mocks.collectAuthorCommits,
    collectGitHubSearch: mocks.collectGitHubSearch,
  };
});

function setupSupabaseForStreak(linkedLogin = "alice-work") {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "streak_freezes") {
      return {
        select: () => ({
          eq: () => ({
            gte: () => Promise.resolve({ data: [], error: null }),
          }),
        }),
      };
    }
    if (table === "users") {
      return {
        select: () => ({
          eq: () => ({
            single: () =>
              Promise.resolve({ data: { timezone: "UTC" }, error: null }),
          }),
        }),
      };
    }
    if (table === "user_github_accounts") {
      return {
        select: () => ({
          eq: () => ({
            eq: () => ({
              single: () =>
                Promise.resolve({
                  data: { github_login: linkedLogin },
                  error: null,
                }),
            }),
          }),
        }),
      };
    }
    return {
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
    };
  });
}

describe("Streak org: account scoping", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-100",
      githubLogin: "alice",
      accessToken: "tok-alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-uuid-100" });
    mocks.getAccountToken.mockResolvedValue("tok-linked");
    setupSupabaseForStreak();
  });

  it("filters fetchCommitStreakDates commits by organization when scope.org is set", async () => {
    const { fetchCommitStreakDates } = await import("@/lib/streak-data");

    mocks.collectAuthorCommits.mockResolvedValue({
      complete: true,
      total: 3,
      items: [
        {
          commit: { author: { date: "2026-05-10T10:00:00Z" } },
          repository: { full_name: "acme-corp/api" },
        },
        {
          commit: { author: { date: "2026-05-09T10:00:00Z" } },
          repository: { full_name: "alice/dotfiles" },
        },
      ],
    });

    const personal = await fetchCommitStreakDates(
      "alice",
      "tok-alice",
      { bypass: true, userId: "gh-100" },
      "UTC"
    );
    const orgOnly = await fetchCommitStreakDates(
      "alice",
      "tok-alice",
      { bypass: true, userId: "gh-100" },
      "UTC",
      "all",
      { org: "acme-corp" }
    );

    expect([...personal]).toEqual(["2026-05-10", "2026-05-09"]);
    expect([...orgOnly]).toEqual(["2026-05-10"]);
  });

  it("keeps distinct cache keys for org-scoped and unscoped streak lookups", async () => {
    const { fetchCommitStreakDates } = await import("@/lib/streak-data");

    mocks.collectAuthorCommits
      .mockResolvedValueOnce({
        complete: true,
        total: 1,
        items: [
          {
            commit: { author: { date: "2026-05-08T10:00:00Z" } },
            repository: { full_name: "alice/dotfiles" },
          },
        ],
      })
      .mockResolvedValueOnce({
        complete: true,
        total: 2,
        items: [
          {
            commit: { author: { date: "2026-05-08T10:00:00Z" } },
            repository: { full_name: "alice/dotfiles" },
          },
          {
            commit: { author: { date: "2026-05-07T10:00:00Z" } },
            repository: { full_name: "acme-corp/web" },
          },
        ],
      });

    const unscoped = await fetchCommitStreakDates(
      "cache-user-1",
      "tok-alice",
      { bypass: false, userId: "cache-scope-user" },
      "UTC"
    );
    const orgScoped = await fetchCommitStreakDates(
      "cache-user-1",
      "tok-alice",
      { bypass: false, userId: "cache-scope-user" },
      "UTC",
      "all",
      { org: "acme-corp" }
    );

    expect([...unscoped]).toEqual(["2026-05-08"]);
    expect([...orgScoped]).toEqual(["2026-05-07"]);
  });

  it("GET /api/metrics/streak rejects malformed org: accountId with 400", async () => {
    const { GET } = await import("@/app/api/metrics/streak/route");
    for (const bad of ["org:", "org:gh-100", "org:combined:acme"]) {
      const req = new NextRequest(
        `http://localhost/api/metrics/streak?accountId=${encodeURIComponent(bad)}`
      );
      const res = await GET(req);
      expect(res.status).toBe(400);
    }
  });

  it("GET /api/metrics/streak returns 404 when org account belongs to an unowned githubId", async () => {
    mocks.getAccountToken.mockResolvedValue(null);
    const { GET } = await import("@/app/api/metrics/streak/route");
    const req = new NextRequest(
      "http://localhost/api/metrics/streak?accountId=org:gh-999:acme-corp"
    );
    const res = await GET(req);
    expect(res.status).toBe(404);
  });

  it("GET /api/metrics/streak scopes commits by organization for org:<githubId>:<orgLogin>", async () => {
    const todayIso = new Date().toISOString();
    mocks.collectAuthorCommits.mockResolvedValue({
      complete: true,
      total: 2,
      items: [
        {
          commit: { author: { date: todayIso } },
          repository: { full_name: "alice/personal-only" },
        },
      ],
    });

    const { GET } = await import("@/app/api/metrics/streak/route");
    const req = new NextRequest(
      "http://localhost/api/metrics/streak?accountId=org:gh-100:acme-corp&refresh=true"
    );
    const res = await GET(req);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.current).toBe(0);
    expect(body.totalActiveDays).toBe(0);
  });

  it("includes org: qualifier when querying fetchCommitStreakDates with public visibility", async () => {
    mocks.collectGitHubSearch.mockResolvedValueOnce({
      items: [{ commit: { author: { date: "2026-10-04T09:00:00Z" } } }],
      total: 1,
      complete: true,
    });

    const { fetchCommitStreakDates } = await import("@/lib/streak-data");
    const dates = await fetchCommitStreakDates(
      "alice",
      "tok-alice",
      { bypass: true, userId: "gh-100" },
      "UTC",
      "public",
      { org: "acme-corp" }
    );

    expect([...dates]).toEqual(["2026-10-04"]);
    expect(mocks.collectGitHubSearch.mock.calls[0]?.[1]).toContain(
      "author:alice org:acme-corp "
    );
  });
});
