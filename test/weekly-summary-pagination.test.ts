import "./setup";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { GitHubRateLimitError } from "@/lib/github-rate-limit";

const mockFetch = vi.fn();
vi.stubGlobal("fetch", mockFetch);

vi.mock("@/lib/server-session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: vi.fn().mockReturnValue(false),
  metricsCacheKey: vi.fn().mockReturnValue("key"),
  withMetricsCache: vi
    .fn()
    .mockImplementation((_opts: unknown, fn: () => unknown) => fn()),
  METRICS_CACHE_TTL_SECONDS: { streak: 60 },
}));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: vi.fn() }));
vi.mock("@/lib/github-accounts", () => ({
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
}));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: vi.fn() } }));
// The streak comes from the contribution calendar; these tests are about the
// PR and issue searches.
vi.mock("@/lib/contribution-days", () => ({
  fetchContributionDays: vi
    .fn()
    .mockResolvedValue(Object.assign(new Set<string>(), { complete: true })),
}));
vi.mock("@/lib/github-search", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-search")>()),
  collectAuthorCommits: vi
    .fn()
    .mockResolvedValue({ items: [], total: 0, complete: true }),
}));

type SearchPage = {
  total: number;
  count: number;
  incomplete?: boolean;
};

const item = {
  created_at: "2026-06-16T10:00:00Z",
  state: "closed",
  state_reason: "completed",
  closed_at: "2026-06-16T11:00:00Z",
  pull_request: { merged_at: "2026-06-16T11:00:00Z" },
};

function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status });
}

/** Answers each search page from `pageFor`; a Response is returned as is. */
function mockSearch(
  pageFor: (type: "pr" | "issue", page: number) => SearchPage | Response
) {
  mockFetch.mockImplementation(async (input: string) => {
    const url = new URL(String(input));
    const type = url.searchParams.get("q")!.includes("type:pr")
      ? "pr"
      : "issue";
    const result = pageFor(type, Number(url.searchParams.get("page")));
    if (result instanceof Response) return result;
    return reply({
      total_count: result.total,
      incomplete_results: result.incomplete ?? false,
      items: Array.from({ length: result.count }, () => item),
    });
  });
}

async function getSummary() {
  vi.mocked(getServerSession).mockResolvedValue({
    accessToken: "token",
    githubLogin: "octocat",
    githubId: "111",
  } as any);
  const { GET } = await import("@/app/api/metrics/weekly-summary/route");
  return GET(new NextRequest("http://localhost/api/metrics/weekly-summary"));
}

describe("GET /api/metrics/weekly-summary pagination", () => {
  beforeEach(() => {
    mockFetch.mockReset();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date("2026-06-17T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("counts PRs and issues beyond the first 100 results", async () => {
    mockSearch((type, page) => {
      const total = type === "pr" ? 230 : 150;
      return { total, count: Math.min(100, total - (page - 1) * 100) };
    });

    const res = await getSummary();
    const data = await res.json();

    expect(res.status).toBe(200);
    expect(data.prs.thisWeek).toEqual({ opened: 230, merged: 230 });
    expect(data.issues.thisWeek).toEqual({ opened: 150, closed: 150 });
    expect(data.complete).toBe(true);
    expect(data.partialReason).toBeUndefined();
  });

  it("flags the summary when GitHub reports incomplete results", async () => {
    mockSearch((type) => ({
      total: 1,
      count: 1,
      incomplete: type === "issue",
    }));

    const data = await (await getSummary()).json();

    expect(data.complete).toBe(false);
    expect(data.partialReason).toBe(
      "GitHub search reported incomplete results"
    );
  });

  it("flags the summary when the closed-issue search is incomplete", async () => {
    mockFetch.mockImplementation(async (input: string) => {
      const query = new URL(String(input)).searchParams.get("q")!;
      return reply({
        total_count: 1,
        incomplete_results: query.includes("closed:>="),
        items: [item],
      });
    });

    const data = await (await getSummary()).json();

    expect(data.issues.thisWeek.closed).toBe(1);
    expect(data.complete).toBe(false);
  });

  it("flags the summary when results exceed the 1,000 item search cap", async () => {
    mockSearch((type) =>
      type === "pr" ? { total: 1200, count: 100 } : { total: 0, count: 0 }
    );

    const data = await (await getSummary()).json();

    expect(data.prs.thisWeek.opened).toBe(1000);
    expect(data.complete).toBe(false);
    expect(data.partialReason).toBe(
      "GitHub Search limits results to 1,000 items"
    );
  });

  it("flags the summary when a later page fails", async () => {
    mockSearch((type, page) => {
      if (type === "issue") return { total: 0, count: 0 };
      return page === 1 ? { total: 150, count: 100 } : reply({}, 500);
    });

    const data = await (await getSummary()).json();

    expect(data.prs.thisWeek.opened).toBe(100);
    expect(data.complete).toBe(false);
    expect(data.partialReason).toBe("GitHub search unavailable");
  });

  it("returns 429, not partial totals, when a later page is rate limited", async () => {
    mockSearch((_type, page) => {
      if (page === 1) return { total: 150, count: 100 };
      // The shared transport reports a rate limit by throwing.
      throw new GitHubRateLimitError(new Date(Date.now() + 30_000), 30);
    });

    const res = await getSummary();

    expect(res.status).toBe(429);
  });
});
