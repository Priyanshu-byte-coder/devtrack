// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  getAllAccounts: vi.fn(),
  getAccountToken: vi.fn(),
  collectAuthorCommits: vi.fn(),
  contributions: vi.fn(),
  prs: vi.fn(),
  streak: vi.fn(),
  supabaseFrom: vi.fn(),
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
vi.mock("@/lib/github-search", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/github-search")>();
  return {
    ...actual,
    collectAuthorCommits: mocks.collectAuthorCommits,
  };
});
vi.mock("@/lib/github-request", () => ({
  githubRequest: vi.fn(async () => Response.json({})),
}));
vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    isMetricsCacheBypassed: () => false,
    cacheGet: vi.fn().mockResolvedValue(null),
    cacheSet: vi.fn().mockResolvedValue(undefined),
    withMetricsCache: (_options: unknown, load: () => unknown) => load(),
  };
});
vi.mock("@/lib/supabase", () => {
  const chain: Record<string, unknown> = {};
  for (const method of ["eq", "gte", "order", "limit"]) {
    chain[method] = vi.fn().mockReturnValue(chain);
  }
  chain.maybeSingle = vi.fn().mockResolvedValue({ data: null, error: null });
  chain.single = vi.fn().mockResolvedValue({
    data: { organizations_config: {} },
    error: null,
  });
  return {
    isSupabaseAdminAvailable: false,
    supabaseAdmin: {
      from: mocks.supabaseFrom.mockReturnValue({
        select: vi.fn().mockReturnValue(chain),
        upsert: vi.fn().mockResolvedValue({ error: null }),
      }),
    },
  };
});
vi.mock("@/lib/ai-quota", () => ({
  checkAiQuota: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/app/api/metrics/contributions/route", () => ({
  GET: mocks.contributions,
}));
vi.mock("@/app/api/metrics/prs/route", () => ({
  GET: mocks.prs,
}));
vi.mock("@/app/api/metrics/streak/route", () => ({
  GET: mocks.streak,
}));

function makeCommits(repoCounts: Record<string, number>) {
  return Object.entries(repoCounts).flatMap(([fullName, count]) =>
    Array.from({ length: count }, (_, idx) => ({
      repository: {
        full_name: fullName,
        html_url: `https://github.com/${fullName}`,
        description: null,
      },
      commit: { author: { date: `2026-11-0${(idx % 9) + 1}T12:00:00Z` } },
    }))
  );
}

describe("GET /api/metrics/repos?accountId=combined & downstream AI pipelines", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    delete process.env.GROQ_API_KEY;

    mocks.getServerSession.mockResolvedValue({
      accessToken: "token-primary",
      githubId: "gh-1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "app-user-1" });
    mocks.getAllAccounts.mockResolvedValue([
      { token: "token-primary", githubId: "gh-1", githubLogin: "alice" },
      { token: "token-work", githubId: "gh-2", githubLogin: "alice-work" },
    ]);

    mocks.contributions.mockImplementation(async () =>
      Response.json({
        data: { "2026-11-01": 150 },
        total: 150,
        timeBlocks: { afternoon: 150 },
      })
    );
    mocks.prs.mockImplementation(async () =>
      Response.json({
        open: 0,
        merged: 0,
        avgReviewHours: 0,
        summary: { mergedExternal: 0 },
      })
    );
    mocks.streak.mockImplementation(async () =>
      Response.json({ current: 1, longest: 5, totalActiveDays: 30 })
    );
  });

  it("preserves completeness, sampledCommits, deduped totalRepos, and combined-owner externalRepos without leaking repoNames", async () => {
    const primaryCommits = makeCommits({
      "alice/main": 40,
      "alice/s1": 5,
      "alice/s2": 4,
      "alice/s3": 3,
      "alice/s4": 3,
      "alice/s5": 3,
      "alice-work/company-repo": 2, // tail repo owned by linked work account
      "oss-org/shared-lib": 1, // tail external repo shared with work account
    });
    const workCommits = makeCommits({
      "alice-work/company-repo": 20,
      "oss-org/shared-lib": 10,
      "oss-org/work-oss": 5,
      "other-org/cli": 4,
    });

    mocks.collectAuthorCommits.mockImplementation(async (login: string) => ({
      items: login === "alice" ? primaryCommits : workCommits,
      complete: true,
    }));

    const { GET } = await import("@/app/api/metrics/repos/route");

    const singleRes = await GET(
      new NextRequest("http://localhost/api/metrics/repos?days=90")
    );
    const singleBody = await singleRes.json();
    expect(singleRes.status).toBe(200);
    expect("repoNames" in singleBody).toBe(false);
    expect(singleBody.totalRepos).toBe(8);
    expect(singleBody.externalRepos).toBe(2);

    const combinedRes = await GET(
      new NextRequest(
        "http://localhost/api/metrics/repos?days=90&accountId=combined"
      )
    );
    const combinedBody = await combinedRes.json();

    expect(combinedRes.status).toBe(200);
    expect("repoNames" in combinedBody).toBe(false);
    expect(combinedBody.complete).toBe(true);
    expect(combinedBody.partialReason).toBeUndefined();
    expect(combinedBody.sampledCommits).toBe(
      primaryCommits.length + workCommits.length
    );
    expect(combinedBody.totalRepos).toBe(10);
    expect(combinedBody.externalRepos).toBe(3);
  });

  it("blocks loadInsightMetrics with 503 when any account in combined repos search is incomplete", async () => {
    mocks.collectAuthorCommits.mockImplementation(async (login: string) => {
      if (login === "alice") {
        return {
          items: makeCommits({ "alice/main": 10 }),
          complete: true,
        };
      }
      return {
        items: makeCommits({ "alice-work/api": 100 }),
        complete: false,
        partialReason: "GitHub search reported incomplete results",
      };
    });

    const { GET } = await import("@/app/api/metrics/repos/route");
    const reposRes = await GET(
      new NextRequest(
        "http://localhost/api/metrics/repos?days=90&accountId=combined"
      )
    );
    const reposBody = await reposRes.json();

    expect(reposBody.complete).toBe(false);
    expect(reposBody.partialReason).toBe(
      "GitHub search reported incomplete results"
    );

    const { InsightMetricsUnavailableError, loadInsightMetrics } =
      await import("@/lib/insight-metrics");

    await expect(
      loadInsightMetrics(
        new Request("http://localhost/api/ai-insights?accountId=combined", {
          headers: { cookie: "next-auth.session-token=tok" },
        })
      )
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof InsightMetricsUnavailableError &&
        err.response.status === 503
    );
  });

  it("gives AI Mentor accurate totalRepoCommits in combined mode instead of overstating concentration from top-6 slices", async () => {
    const primaryCounts: Record<string, number> = { "alice/main": 60 };
    for (let i = 0; i < 25; i++) {
      primaryCounts[`alice/side-${i}`] = 1;
    }
    const workCounts: Record<string, number> = { "alice/main": 40 };
    for (let i = 0; i < 25; i++) {
      workCounts[`alice-work/side-${i}`] = 1;
    }

    mocks.collectAuthorCommits.mockImplementation(async (login: string) => ({
      items: makeCommits(login === "alice" ? primaryCounts : workCounts),
      complete: true,
    }));

    // Combined top slices sum to 100 + 10 = 110 (90.9% > 80%), while true
    // sampledCommits = 85 + 65 = 150 (100 / 150 = 66.7% <= 80%).
    const { GET } = await import("@/app/api/ai-insights/route");
    const res = await GET(
      new Request("http://localhost/api/ai-insights?accountId=combined", {
        headers: { cookie: "next-auth.session-token=tok" },
      })
    );
    const body = await res.json();

    expect(res.status).toBe(200);
    const insightIds = body.data.insights.map(
      (item: { id: string }) => item.id
    );
    expect(insightIds).not.toContain("repo-concentration");
  });

  it("credits real external OSS tail repos for Open Source Hero while excluding sibling linked-account repos in combined Personality Report", async () => {
    mocks.collectAuthorCommits.mockImplementation(async (login: string) => {
      if (login === "alice") {
        return {
          items: makeCommits({
            "alice/main": 30,
            "alice-work/company-repo": 5,
          }),
          complete: true,
        };
      }
      return {
        items: makeCommits({
          "alice-work/company-repo": 20,
          "alice-work/svc-1": 8,
          "alice-work/svc-2": 7,
          "alice-work/svc-3": 6,
          "alice-work/svc-4": 5,
          "alice-work/svc-5": 4,
          // Tail external OSS repos beyond top 6 for alice-work
          "oss-org/alpha": 2,
          "oss-org/beta": 1,
          "oss-org/gamma": 1,
        }),
        complete: true,
      };
    });

    // Spread the commits over 3 days so the personality route clears its
    // activity threshold and still builds the report
    mocks.contributions.mockImplementation(async () =>
      Response.json({
        data: { "2026-11-01": 50, "2026-11-02": 50, "2026-11-03": 50 },
        total: 150,
        timeBlocks: { afternoon: 150 },
      })
    );

    const { GET: getPersonality } = await import("@/app/api/personality/route");
    const heroRes = await getPersonality(
      new Request("http://localhost/api/personality?accountId=combined", {
        headers: { cookie: "next-auth.session-token=tok" },
      })
    );
    const heroBody = await heroRes.json();

    expect(heroRes.status).toBe(200);
    expect(heroBody.data.collaborationStyle).toBe("Open Source Hero");

    // When all commits are only in alice/* and sibling alice-work/* repos,
    // combined mode must stay "Solo Coder" rather than counting alice-work as external.
    mocks.collectAuthorCommits.mockImplementation(async (login: string) => ({
      items: makeCommits(
        login === "alice"
          ? { "alice/main": 30, "alice-work/company-repo": 5 }
          : { "alice-work/company-repo": 20, "alice-work/svc-1": 8 }
      ),
      complete: true,
    }));

    const soloRes = await getPersonality(
      new Request("http://localhost/api/personality?accountId=combined", {
        headers: { cookie: "next-auth.session-token=tok" },
      })
    );
    const soloBody = await soloRes.json();

    expect(soloRes.status).toBe(200);
    expect(soloBody.data.collaborationStyle).toBe("Solo Coder");
  });
});
