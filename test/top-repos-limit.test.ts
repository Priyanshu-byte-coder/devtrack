/**
 * /api/metrics/repos returns only the top 6 repos (sized for the dashboard
 * widget). Features that describe a user's activity across repos must use
 * the totals from the same response, not the length or sum of that list.
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { analyzePatterns } from "@/lib/ai-mentor";

const mocks = vi.hoisted(() => ({
  metrics: vi.fn(),
  upsert: vi.fn().mockResolvedValue({ error: null }),
}));

// The AI routes record usage through Sentry. Loading the real SDK is slow enough
// to time out the first test that imports one on a busy machine.
vi.mock("@sentry/nextjs", () => ({ logger: { info: vi.fn() } }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn().mockResolvedValue({
    accessToken: "token",
    githubId: "1",
    githubLogin: "alice",
  }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn().mockResolvedValue({ id: "user-1" }),
}));
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const m of ["eq", "gte", "order", "limit"]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  return {
    isSupabaseAdminAvailable: false,
    supabaseAdmin: {
      from: vi.fn().mockReturnValue({
        select: vi.fn().mockReturnValue(chain),
        upsert: mocks.upsert,
      }),
    },
  };
});
vi.mock("@/lib/insight-metrics", () => ({
  loadInsightMetrics: mocks.metrics,
  InsightMetricsUnavailableError: class extends Error {},
}));
vi.mock("@/lib/metrics-cache", async (original) => ({
  ...(await original<object>()),
  isMetricsCacheBypassed: () => false,
  withMetricsCache: (_options: unknown, load: () => unknown) => load(),
}));
vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(async () => Response.json({})),
}));
vi.mock("@/lib/github-search", async (original) => {
  const commit = (repo: string) => ({
    repository: { full_name: `alice/${repo}`, html_url: "", description: null },
    commit: { author: { date: "2026-11-01" } },
  });
  // 12 repos: 40 commits in "main" and 3 in each of 11 side projects.
  const items = [
    ...Array.from({ length: 40 }, () => commit("main")),
    ...Array.from({ length: 11 }, (_, i) =>
      Array.from({ length: 3 }, () => commit(`side-${i}`))
    ).flat(),
  ];
  return {
    ...(await original<object>()),
    collectAuthorCommits: vi.fn(async () => ({ items, complete: true })),
    scopeCommits: (commits: unknown) => commits,
  };
});

describe("GET /api/metrics/repos", () => {
  it("reports how many repos the user committed to, not just the top 6", async () => {
    const { GET } = await import("@/app/api/metrics/repos/route");
    const res = await GET(
      new NextRequest("http://localhost/api/metrics/repos?days=90")
    );
    const body = await res.json();

    expect(body.repos).toHaveLength(6);
    expect(body.totalRepos).toBe(12);
    expect(body.sampledCommits).toBe(73);
  });

  it("counts the repos the user doesn't own, ignoring login case", async () => {
    const commit = (fullName: string) => ({
      repository: { full_name: fullName, html_url: "", description: null },
      commit: { author: { date: "2026-11-01" } },
    });
    const search = await import("@/lib/github-search");
    vi.mocked(search.collectAuthorCommits).mockResolvedValueOnce({
      items: [
        commit("alice/app"),
        commit("Alice/notes"),
        commit("bob/lib"),
        commit("bob/lib"),
        commit("acme-org/api"),
      ],
      complete: true,
    } as unknown as Awaited<ReturnType<typeof search.collectAuthorCommits>>);
    const { GET } = await import("@/app/api/metrics/repos/route");
    const body = await (
      await GET(new NextRequest("http://localhost/api/metrics/repos?days=90"))
    ).json();

    expect(body.totalRepos).toBe(4);
    expect(body.externalRepos).toBe(2);
  });
});

describe("GET /api/personality", () => {
  beforeEach(() => {
    delete process.env.GROQ_API_KEY;
  });

  it("bases collaboration on repos owned by others, not on the user's own", async () => {
    const top6 = [
      { name: "alice/main", commits: 40 },
      ...Array.from({ length: 5 }, (_, i) => ({
        name: `alice/side-${i}`,
        commits: 3,
      })),
    ];
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-11-01": 25, "2026-11-02": 24, "2026-11-03": 24 },
        timeBlocks: { afternoon: 73 },
      },
      { open: 0, merged: 0, avgReviewHours: 0 },
      { current: 1, longest: 5, totalActiveDays: 30 },
      { repos: top6, totalRepos: 12, externalRepos: 0, sampledCommits: 73 },
    ]);
    const { GET } = await import("@/app/api/personality/route");
    const body = await (
      await GET(new Request("http://localhost/api/personality"))
    ).json();

    // 12 repos, all alice's own, and no merged PRs: not a collaborator.
    expect(body.data.collaborationStyle).toBe("Solo Coder");
    expect(body.data.strengths).not.toContain("Strong collaborator");
  });

  it("makes an Open Source Hero of someone committing to 3+ repos owned by others", async () => {
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-11-01": 25, "2026-11-02": 24, "2026-11-03": 24 },
        timeBlocks: { afternoon: 73 },
      },
      { open: 0, merged: 0, avgReviewHours: 0 },
      { current: 1, longest: 5, totalActiveDays: 30 },
      {
        repos: [{ name: "alice/main", commits: 40 }],
        totalRepos: 12,
        externalRepos: 3,
        sampledCommits: 73,
      },
    ]);
    const { GET } = await import("@/app/api/personality/route");
    const body = await (
      await GET(new Request("http://localhost/api/personality"))
    ).json();

    expect(body.data.collaborationStyle).toBe("Open Source Hero");
  });

  it("does not count PRs merged into the user's own repos as collaboration", async () => {
    mocks.metrics.mockResolvedValue([
      {
        data: { "2026-11-01": 25, "2026-11-02": 24, "2026-11-03": 24 },
        timeBlocks: { afternoon: 73 },
      },
      {
        open: 0,
        merged: 20,
        avgReviewHours: 2,
        summary: { mergedExternal: 0 },
      },
      { current: 1, longest: 5, totalActiveDays: 30 },
      {
        repos: [{ name: "alice/main", commits: 73 }],
        totalRepos: 1,
        externalRepos: 0,
        sampledCommits: 73,
      },
    ]);
    const { GET } = await import("@/app/api/personality/route");
    const body = await (
      await GET(new Request("http://localhost/api/personality"))
    ).json();

    expect(body.data.collaborationStyle).toBe("Solo Coder");
    expect(body.data.strengths).not.toContain("Strong collaborator");
  });
});

describe("GET /api/ai-insights (AI Mentor)", () => {
  it("does not say one repo dominates when the top 6 repos are only part of the work", async () => {
    // 50 commits in "main" plus 2 in each of 20 side repos: 90 commits, 21 repos.
    const top6 = [
      { name: "alice/main", commits: 50 },
      ...Array.from({ length: 5 }, (_, i) => ({
        name: `alice/side-${i}`,
        commits: 2,
      })),
    ];
    mocks.metrics.mockResolvedValue([
      { data: { "2026-11-01": 90 } },
      { open: 0, merged: 0, avgReviewHours: 0 },
      { current: 1, longest: 5, totalActiveDays: 30 },
      { repos: top6, totalRepos: 21, sampledCommits: 90 },
    ]);
    const { GET } = await import("@/app/api/ai-insights/route");
    const body = await (
      await GET(new Request("http://localhost/api/ai-insights"))
    ).json();

    const ids = body.data.insights.map((i: { id: string }) => i.id);
    expect(ids).not.toContain("repo-concentration");
  });
});

describe("analyzePatterns repo concentration", () => {
  // 50 commits in "main" plus 2 in each of 20 side repos: 90 commits, 21 repos.
  const top6 = [
    { name: "alice/main", commits: 50 },
    ...Array.from({ length: 5 }, (_, i) => ({
      name: `alice/side-${i}`,
      commits: 2,
    })),
  ];
  const base = {
    commits: [],
    prs: { merged: 0, open: 0, avgMergeTimeDays: 0 },
    streak: { current: 0, longest: 0, activeDays: 30 },
  };

  it("measures the share against all commits, not just the top 6 repos", () => {
    const insights = analyzePatterns({
      ...base,
      repos: top6,
      totalRepoCommits: 90,
    });

    // 50 / 90 = 56%, below the 80% threshold (the top-6 sum gave 83%).
    expect(insights.find((i) => i.id === "repo-concentration")).toBeUndefined();
  });

  it("reports the real share when one repo does dominate", () => {
    const insights = analyzePatterns({
      ...base,
      repos: top6,
      totalRepoCommits: 60,
    });

    expect(
      insights.find((i) => i.id === "repo-concentration")?.description
    ).toMatch(/^83% of your commits/);
  });
});
