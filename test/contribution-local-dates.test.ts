// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/metrics/contributions/route";
import {
  collectAuthorCommits,
  resetCommitTimelines,
} from "@/lib/github-search";
import { metricsCacheKey } from "@/lib/metrics-cache";
import { getAllAccounts, getAccountToken } from "@/lib/github-accounts";

const githubRequest = vi.hoisted(() => vi.fn());
const settings = vi.hoisted(() => ({ excludedOrgs: [] as string[] }));

vi.mock("@/lib/github-request", () => ({ githubRequest }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({
    githubLogin: "alice",
    githubId: "1",
    accessToken: "test-token",
  }),
}));
vi.mock("@/lib/supabase-admin", () => ({ isSupabaseAdminAvailable: true }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        single: async () => ({
          data:
            table === "users"
              ? {
                  organizations_config: Object.fromEntries(
                    settings.excludedOrgs.map((org) => [org, false])
                  ),
                }
              : { github_login: "alice-work" },
        }),
      };
      return chain;
    },
  },
}));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async () => ({ id: "app-alice" }),
}));
vi.mock("@/lib/github-accounts", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/github-accounts")>()),
  getAccountToken: vi.fn(),
  getAllAccounts: vi.fn(),
}));
vi.mock("@/lib/metrics-cache", () => ({
  isMetricsCacheBypassed: () => false,
  metricsCacheKey: vi.fn(() => "fixture"),
  METRICS_CACHE_TTL_SECONDS: { contributions: 60 },
  withMetricsCache: (_options: unknown, load: () => unknown) => load(),
}));

const REPO = "alice/demo";

// Model both Search query forms so the new regression fails on actual
// lost commit membership rather than on a mock that rejects the old query.
function searchBounds(query: string) {
  const range = /author-date:(\d{4}-\d{2}-\d{2})\.\.(\d{4}-\d{2}-\d{2})/.exec(
    query
  );
  const since =
    range?.[1] ?? /author-date:>=(\d{4}-\d{2}-\d{2})/.exec(query)?.[1];
  expect(since).toBeDefined();
  return { since: since!, until: range?.[2] };
}

function matchesSearchDate(
  timestamp: string,
  bounds: ReturnType<typeof searchBounds>
) {
  const day = new Date(timestamp).toISOString().slice(0, 10);
  return day >= bounds.since && (!bounds.until || day <= bounds.until);
}

function serveBoundaryCommits(
  start: string,
  endExclusive: string,
  options: { incomplete?: boolean; allowSearch?: boolean } = {}
) {
  const startMs = Date.parse(start);
  const endMs = Date.parse(endExclusive);
  const nodes = [
    { oid: "before-start", time: startMs - 1 },
    { oid: "at-start", time: startMs },
    { oid: "before-end", time: endMs - 1 },
    { oid: "at-end", time: endMs },
  ].map(({ oid, time }) => ({
    oid,
    authoredDate: new Date(time).toISOString(),
    messageHeadline: oid,
    url: `https://github.com/${REPO}/commit/${oid}`,
  }));

  const repositories = {
    totalRepositoriesWithContributedCommits: options.incomplete ? 2 : 1,
    commitContributionsByRepository: [{ repository: { nameWithOwner: REPO } }],
  };

  githubRequest.mockImplementation(async (url: string, init: RequestInit) => {
    if (
      options.allowSearch &&
      url.startsWith("https://api.github.com/search/commits?")
    ) {
      const query = new URL(url).searchParams.get("q") ?? "";
      expect(query).toContain("author:alice");
      const bounds = searchBounds(query);
      const items = nodes
        .filter((node) => matchesSearchDate(node.authoredDate, bounds))
        .reverse()
        .map((node) => ({
          sha: node.oid,
          html_url: node.url,
          commit: {
            author: { date: node.authoredDate },
            message: node.messageHeadline,
          },
          repository: { full_name: REPO },
        }));
      return Response.json({
        total_count: items.length,
        items,
        incomplete_results: options.incomplete ?? false,
      });
    }
    expect(url).toBe("https://api.github.com/graphql");
    const linked =
      new Headers(init.headers).get("Authorization") === "Bearer linked-token";
    const { query, variables } = JSON.parse(String(init.body));
    if (query.includes("query CommitRepos")) {
      return Response.json({
        data: {
          user: {
            id: linked ? "U_2" : "U_1",
            year: repositories,
            recent: repositories,
          },
        },
      });
    }
    expect(query).toContain("query CommitHistory");
    expect(variables.author).toBe(linked ? "U_2" : "U_1");
    expect(`${variables.o0}/${variables.n0}`).toBe(REPO);
    return Response.json({
      data: {
        r0: {
          nameWithOwner: REPO,
          url: `https://github.com/${REPO}`,
          description: null,
          defaultBranchRef: {
            target: {
              history: {
                pageInfo: { hasNextPage: false, endCursor: null },
                nodes: nodes
                  .filter(
                    (node) =>
                      Date.parse(node.authoredDate) >=
                      Date.parse(variables.since)
                  )
                  .map((node) =>
                    linked ? { ...node, oid: `linked-${node.oid}` } : node
                  ),
              },
            },
          },
        },
      },
    });
  });
}

async function readRange(
  from: string,
  to: string,
  timezone: string | null,
  repo?: string,
  accountId?: string
) {
  const url = new URL("http://localhost/api/metrics/contributions");
  url.searchParams.set("from", from);
  url.searchParams.set("to", to);
  if (timezone !== null) url.searchParams.set("timezone", timezone);
  if (repo) url.searchParams.set("repo", repo);
  if (accountId) url.searchParams.set("accountId", accountId);
  const response = await GET(new NextRequest(url));
  expect(response.status).toBe(200);
  return response.json();
}

function readDay(day: string, timezone: string | null) {
  return readRange(day, day, timezone);
}

function shiftDay(day: string, delta: number) {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}

describe("GET /api/metrics/contributions — custom local date bounds", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-16T12:00:00Z"));
    githubRequest.mockReset();
    vi.mocked(metricsCacheKey).mockClear();
    settings.excludedOrgs = [];
    vi.mocked(getAccountToken).mockReset().mockResolvedValue("linked-token");
    vi.mocked(getAllAccounts)
      .mockReset()
      .mockResolvedValue([
        { githubId: "1", githubLogin: "alice", token: "test-token" },
        { githubId: "2", githubLogin: "alice-work", token: "linked-token" },
      ]);
    resetCommitTimelines();
  });

  afterEach(() => {
    resetCommitTimelines();
    githubRequest.mockReset();
    vi.useRealTimers();
  });

  it.each([
    {
      zone: "Asia/Kolkata",
      day: "2026-12-14",
      start: "2026-12-13T18:30:00Z",
      end: "2026-12-14T18:30:00Z",
    },
    {
      zone: "America/Los_Angeles",
      day: "2026-12-14",
      start: "2026-12-14T08:00:00Z",
      end: "2026-12-15T08:00:00Z",
    },
    {
      zone: "America/New_York",
      day: "2026-03-08",
      start: "2026-03-08T05:00:00Z",
      end: "2026-03-09T04:00:00Z",
    },
    {
      zone: "America/New_York",
      day: "2026-11-01",
      start: "2026-11-01T04:00:00Z",
      end: "2026-11-02T05:00:00Z",
    },
    {
      zone: "UTC",
      day: "2026-12-14",
      start: "2026-12-14T00:00:00Z",
      end: "2026-12-15T00:00:00Z",
    },
    {
      zone: null,
      day: "2026-12-14",
      start: "2026-12-14T00:00:00Z",
      end: "2026-12-15T00:00:00Z",
    },
  ])(
    "uses the inclusive local day $day in $zone",
    async ({ zone, day, start, end }) => {
      serveBoundaryCommits(start, end);
      const previous = shiftDay(day, -1);
      const next = shiftDay(day, 1);
      const included = await readDay(day, zone);
      const earlier = await readDay(previous, zone);
      const later = await readDay(next, zone);

      // Check identities as well as totals: an unwanted boundary commit can
      // otherwise replace a missing valid commit without changing the total.
      expect.soft(included).toMatchObject({
        days: 1,
        complete: true,
        total: 2,
        sampledCommits: 2,
        data: { [day]: 2 },
        commits: [
          { sha: "before-end", date: day },
          { sha: "at-start", date: day },
        ],
        timeBlocks: { morning: 0, afternoon: 0, evening: 0, night: 2 },
      });
      expect.soft(included.data).toEqual({ [day]: 2 });
      expect.soft(earlier).toMatchObject({
        total: 1,
        sampledCommits: 1,
        commits: [{ sha: "before-start", date: previous }],
      });
      expect.soft(earlier.data).toEqual({ [previous]: 1 });
      expect.soft(later).toMatchObject({
        total: 1,
        sampledCommits: 1,
        commits: [{ sha: "at-end", date: next }],
      });
      expect.soft(later.data).toEqual({ [next]: 1 });
      // All three requests reuse the same real commit timeline.
      expect(githubRequest).toHaveBeenCalledTimes(2);
    }
  );

  it.each([
    {
      zone: "America/Los_Angeles",
      start: "2025-12-15T08:00:00Z",
      end: "2025-12-16T08:00:00Z",
    },
    {
      zone: "Etc/UTC",
      start: "2025-12-15T00:00:00Z",
      end: "2025-12-16T00:00:00Z",
    },
  ])(
    "keeps $zone on the shared timeline at its oldest day",
    async ({ zone, start, end }) => {
      // 2025-12-15 is exactly 366 days before the fixed clock above.
      serveBoundaryCommits(start, end, { allowSearch: true });
      const result = await readDay("2025-12-15", zone);
      expect(result).toMatchObject({
        total: 2,
        complete: true,
        data: { "2025-12-15": 2 },
        commits: [{ sha: "before-end" }, { sha: "at-start" }],
      });
      expect(githubRequest).toHaveBeenCalledTimes(2);
      expect(
        githubRequest.mock.calls.every(
          ([url]) => url === "https://api.github.com/graphql"
        )
      ).toBe(true);
    }
  );

  it("uses older Search when the local start really predates the timeline", async () => {
    serveBoundaryCommits("2025-12-14T18:30:00Z", "2025-12-15T18:30:00Z", {
      allowSearch: true,
    });
    const result = await readDay("2025-12-15", "Asia/Kolkata");
    expect(result).toMatchObject({
      complete: true,
      total: 2,
      sampledCommits: 2,
      data: { "2025-12-15": 2 },
      commits: [{ sha: "before-end" }, { sha: "at-start" }],
    });
    expect(githubRequest).toHaveBeenCalledTimes(1);
    const url = new URL(String(githubRequest.mock.calls[0][0]));
    expect(url.pathname).toBe("/search/commits");
    expect(searchBounds(url.searchParams.get("q") ?? "").since).toBe(
      "2025-12-14"
    );
  });

  it("does not let newer commits exhaust Search's result budget at the timeline cutoff", async () => {
    // The requested local day overlaps the preceding UTC day, so this
    // request really does need Search rather than the 366-day timeline.
    const makeCommit = (sha: string, date: string) => ({
      sha,
      html_url: `https://github.com/${REPO}/commit/${sha}`,
      commit: { author: { date }, message: sha },
      repository: { full_name: REPO },
    });
    const all = [
      ...Array.from({ length: 1000 }, (_, i) =>
        makeCommit(
          `newer-${i}`,
          new Date(Date.parse("2025-12-20T00:00:00Z") + i * 1000).toISOString()
        )
      ),
      makeCommit("outside-local-end", "2025-12-15T18:30:00Z"),
      makeCommit("inside-timeline", "2025-12-15T12:00:00Z"),
      makeCommit("before-timeline", "2025-12-14T18:30:00Z"),
      makeCommit("outside-local-start", "2025-12-14T18:29:59.999Z"),
    ];
    githubRequest.mockImplementation(async (url: string) => {
      const request = new URL(url);
      expect(request.pathname).toBe("/search/commits");
      expect(request.searchParams.get("sort")).toBe("author-date");
      expect(request.searchParams.get("order")).toBe("desc");
      const bounds = searchBounds(request.searchParams.get("q") ?? "");
      const matching = all
        .filter((item) => matchesSearchDate(item.commit.author.date, bounds))
        .sort((a, b) =>
          b.commit.author.date.localeCompare(a.commit.author.date)
        );
      const page = Number(request.searchParams.get("page"));
      const perPage = Number(request.searchParams.get("per_page"));
      const offset = (page - 1) * perPage;
      return Response.json({
        total_count: matching.length,
        items: matching.slice(offset, Math.min(offset + perPage, 1000)),
        incomplete_results: false,
      });
    });

    const result = await readDay("2025-12-15", "Asia/Kolkata");
    expect(result).toMatchObject({
      complete: true,
      total: 2,
      sampledCommits: 2,
      data: { "2025-12-15": 2 },
      commits: [
        { sha: "inside-timeline", date: "2025-12-15" },
        { sha: "before-timeline", date: "2025-12-15" },
      ],
    });
    expect(result.partialReason).toBeUndefined();
    expect(githubRequest).toHaveBeenCalledTimes(1);
    const url = new URL(String(githubRequest.mock.calls[0][0]));
    expect(url.searchParams.get("q")).toBe(
      "author:alice author-date:2025-12-14..2025-12-16"
    );
  });

  it("preserves unbounded older Search for existing collector callers", async () => {
    serveBoundaryCommits("2025-12-13T18:30:00Z", "2025-12-14T18:30:00Z", {
      allowSearch: true,
    });
    const result = await collectAuthorCommits(
      "alice",
      "2025-12-13",
      "test-token"
    );
    expect(result.complete).toBe(true);
    expect(result.items).toHaveLength(4);
    expect(githubRequest).toHaveBeenCalledTimes(1);
    const url = new URL(String(githubRequest.mock.calls[0][0]));
    expect(url.searchParams.get("q")).toBe(
      "author:alice author-date:>=2025-12-13"
    );
  });

  it("preserves partial Search results while counting only accepted commits", async () => {
    serveBoundaryCommits("2025-12-13T18:30:00Z", "2025-12-14T18:30:00Z", {
      allowSearch: true,
      incomplete: true,
    });
    const result = await readDay("2025-12-14", "Asia/Kolkata");
    expect(result).toMatchObject({
      total: 2,
      sampledCommits: 2,
      data: { "2025-12-14": 2 },
      complete: false,
      partialReason: "GitHub search reported incomplete results",
    });
  });

  it("preserves partial GraphQL timeline results", async () => {
    serveBoundaryCommits("2026-12-13T18:30:00Z", "2026-12-14T18:30:00Z", {
      incomplete: true,
    });
    const result = await readDay("2026-12-14", "Asia/Kolkata");
    expect(result).toMatchObject({
      total: 2,
      sampledCommits: 2,
      complete: false,
      partialReason: "Commit history exceeds the 100-repository limit",
    });
  });

  it("respects a multi-day range across a year boundary and repository filtering", async () => {
    serveBoundaryCommits("2025-12-30T18:30:00Z", "2026-01-01T18:30:00Z");
    const result = await readRange(
      "2025-12-31",
      "2026-01-01",
      "Asia/Kolkata",
      REPO
    );
    expect(result).toMatchObject({
      days: 2,
      total: 2,
      sampledCommits: 2,
      commits: [
        { sha: "before-end", date: "2026-01-01" },
        { sha: "at-start", date: "2025-12-31" },
      ],
    });
    expect(result.data).toEqual({ "2025-12-31": 1, "2026-01-01": 1 });
    const excluded = await readRange(
      "2025-12-31",
      "2026-01-01",
      "Asia/Kolkata",
      "alice/other"
    );
    expect(excluded).toMatchObject({
      total: 0,
      sampledCommits: 0,
      commits: [],
      data: {},
      timeBlocks: { morning: 0, afternoon: 0, evening: 0, night: 0 },
      edgeHours: { before9am: 0, after9pm: 0 },
    });
    expect(githubRequest).toHaveBeenCalledTimes(2);
  });

  it("keeps custom cache keys separated by timezone and requested dates", async () => {
    serveBoundaryCommits("2026-12-13T18:30:00Z", "2026-12-14T18:30:00Z");
    await readDay("2026-12-14", "Asia/Kolkata");
    await readDay("2026-12-14", "America/Los_Angeles");
    expect(metricsCacheKey).toHaveBeenCalledWith(
      "1",
      "contributions",
      expect.objectContaining({
        v: 2,
        days: 1,
        from: "2026-12-14",
        to: "2026-12-14",
        timezone: "Asia/Kolkata",
        githubLogin: "alice",
      })
    );
    expect(metricsCacheKey).toHaveBeenCalledWith(
      "1",
      "contributions",
      expect.objectContaining({
        v: 2,
        days: 1,
        from: "2026-12-14",
        to: "2026-12-14",
        timezone: "America/Los_Angeles",
        githubLogin: "alice",
      })
    );
    expect(githubRequest).toHaveBeenCalledTimes(2);
  });

  it("applies local boundaries to a linked account", async () => {
    serveBoundaryCommits("2026-12-13T18:30:00Z", "2026-12-14T18:30:00Z");
    const result = await readRange(
      "2026-12-14",
      "2026-12-14",
      "Asia/Kolkata",
      undefined,
      "2"
    );
    expect(result).toMatchObject({
      total: 2,
      sampledCommits: 2,
      complete: true,
      data: { "2026-12-14": 2 },
      commits: [
        { sha: "linked-before-end", date: "2026-12-14" },
        { sha: "linked-at-start", date: "2026-12-14" },
      ],
      edgeHours: { before9am: 0, after9pm: 2 },
    });
    expect(getAccountToken).toHaveBeenCalledWith("app-alice", "2");
    expect(metricsCacheKey).toHaveBeenCalledWith(
      "2",
      "contributions",
      expect.objectContaining({ githubLogin: "alice-work" })
    );
    expect(githubRequest).toHaveBeenCalledTimes(2);
  });

  it("merges only locally accepted commits from both accounts", async () => {
    serveBoundaryCommits("2026-12-13T18:30:00Z", "2026-12-14T18:30:00Z");
    const result = await readRange(
      "2026-12-14",
      "2026-12-14",
      "Asia/Kolkata",
      undefined,
      "combined"
    );
    expect(result).toMatchObject({
      total: 4,
      sampledCommits: 4,
      complete: true,
      data: { "2026-12-14": 4 },
      timeBlocks: { morning: 0, afternoon: 0, evening: 0, night: 4 },
      edgeHours: { before9am: 0, after9pm: 4 },
    });
    expect(
      result.commits.map((commit: { sha: string }) => commit.sha).sort()
    ).toEqual([
      "at-start",
      "before-end",
      "linked-at-start",
      "linked-before-end",
    ]);
    expect(githubRequest).toHaveBeenCalledTimes(4);
  });

  it("preserves organization selection and exclusion in local ranges", async () => {
    settings.excludedOrgs = ["alice"];
    serveBoundaryCommits("2026-12-13T18:30:00Z", "2026-12-14T18:30:00Z");
    const excluded = await readDay("2026-12-14", "Asia/Kolkata");
    expect(excluded).toMatchObject({
      total: 0,
      sampledCommits: 0,
      commits: [],
      data: {},
    });
    const selected = await readRange(
      "2026-12-14",
      "2026-12-14",
      "Asia/Kolkata",
      undefined,
      "org:1:alice"
    );
    expect(selected).toMatchObject({
      total: 2,
      sampledCommits: 2,
      data: { "2026-12-14": 2 },
    });
    expect(githubRequest).toHaveBeenCalledTimes(2);
  });
});
