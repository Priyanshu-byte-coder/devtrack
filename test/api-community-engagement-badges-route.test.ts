import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  fetchFn: vi.fn(),
  badgeCacheTtl: vi.fn(),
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
  isSupabaseAdminAvailable: true,
}));
vi.mock("@/lib/metrics-cache", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/metrics-cache")>();
  return {
    ...actual,
    isMetricsCacheBypassed: vi.fn(() => true),
    withMetricsCache: vi.fn(
      async (
        opts: {
          key: string;
          ttlSeconds: number | ((fresh: unknown) => number);
        },
        callback: () => Promise<unknown>
      ) => {
        const fresh = await callback();
        if (opts.key.includes(":devtrack-badges:")) {
          mocks.badgeCacheTtl(
            typeof opts.ttlSeconds === "function"
              ? opts.ttlSeconds(fresh)
              : opts.ttlSeconds
          );
        }
        return fresh;
      }
    ),
  };
});

vi.stubGlobal("fetch", mocks.fetchFn);

import {
  GET,
  type DevTrackBadge,
} from "@/app/api/metrics/community-engagement/route";

const SESSION = {
  githubId: "gh-4278",
  githubLogin: "alice",
  accessToken: "tok-alice",
};
const USER = { id: "user-uuid-4278" };

interface BadgeUpsertRow {
  user_id: string;
  badge_id: string;
  earned_at: string;
}

interface SupabaseSetupOptions {
  freezes?: string[];
  timezone?: string | null;
  milestones?: number[];
  existingBadges?: Array<{ badge_id: string; earned_at: string }>;
  upsertedRows?: BadgeUpsertRow[];
}

function setupSupabase({
  freezes = [],
  timezone = "UTC",
  milestones = [],
  existingBadges = [],
  upsertedRows = [],
}: SupabaseSetupOptions = {}) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "streak_freezes") {
      return {
        select: () => ({
          eq: () => ({
            gte: async () => ({
              data: freezes.map((freeze_date) => ({ freeze_date })),
              error: null,
            }),
          }),
        }),
      };
    }

    if (table === "users") {
      return {
        select: () => ({
          eq: () => ({
            single: async () => ({
              data: { timezone },
              error: null,
            }),
          }),
        }),
      };
    }

    if (table === "streak_milestones") {
      const sorted = [...milestones]
        .sort((a, b) => b - a)
        .map((streak_count) => ({ streak_count }));
      return {
        select: () => ({
          eq: () => ({
            order: () => ({
              limit: async (n: number) => ({
                data: sorted.slice(0, n),
                error: null,
              }),
            }),
          }),
        }),
      };
    }

    if (table === "devtrack_badges") {
      return {
        select: () => ({
          eq: async () => ({
            data: existingBadges,
            error: null,
          }),
        }),
        upsert: vi.fn(async (rows: BadgeUpsertRow[]) => {
          upsertedRows.push(...rows);
          return { error: null };
        }),
      };
    }

    throw new Error(`Unexpected table: ${table}`);
  });
}

interface GitHubFetchOptions {
  commitDates?: string[];
  commitSearchStatus?: number;
  totalCommits?: number;
  commitCountFailure?: "rate-limit" | "network" | "invalid-json" | "incomplete";
  totalPrs?: number;
  totalReviews?: number;
  openSourcePrs?: number;
  issuesClosed?: number;
}

function setupGitHubFetch({
  commitDates = [],
  commitSearchStatus = 200,
  totalCommits = commitDates.length,
  commitCountFailure,
  totalPrs = 0,
  totalReviews = 0,
  openSourcePrs = 0,
  issuesClosed = 0,
}: GitHubFetchOptions = {}) {
  mocks.fetchFn.mockImplementation(async (input: RequestInfo | URL) => {
    const url = String(input);

    if (url.includes("/search/commits")) {
      if (url.includes("per_page=100")) {
        if (commitSearchStatus !== 200) {
          return new Response(JSON.stringify({ message: "error" }), {
            status: commitSearchStatus,
          });
        }
        return new Response(
          JSON.stringify({
            total_count: commitDates.length,
            items: commitDates.map((date, idx) => ({
              sha: `sha-${idx}`,
              commit: { author: { date: `${date}T12:00:00Z` } },
              repository: { full_name: "alice/app" },
            })),
          }),
          { status: 200, headers: { "content-type": "application/json" } }
        );
      }

      if (commitCountFailure === "rate-limit") {
        return new Response(JSON.stringify({ message: "Rate limited" }), {
          status: 403,
        });
      }
      if (commitCountFailure === "network") {
        throw new Error("GitHub request timed out");
      }
      if (commitCountFailure === "invalid-json") {
        return new Response("not JSON", { status: 200 });
      }
      if (commitCountFailure === "incomplete") {
        return Response.json({ total_count: 500, incomplete_results: true });
      }

      return new Response(JSON.stringify({ total_count: totalCommits }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    if (url.includes("/search/issues")) {
      let count = 0;
      if (url.includes("reviewed-by:")) count = totalReviews;
      else if (url.includes("-user:")) count = openSourcePrs;
      else if (url.includes("type%3Apr") || url.includes("type:pr"))
        count = totalPrs;
      else if (url.includes("type%3Aissue") || url.includes("type:issue"))
        count = issuesClosed;

      return new Response(JSON.stringify({ total_count: count }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }

    throw new Error(`Unexpected fetch URL: ${url}`);
  });
}

function makeDates(startIso: string, count: number): string[] {
  const [y, m, d] = startIso.split("-").map(Number);
  return Array.from({ length: count }, (_, idx) =>
    new Date(Date.UTC(y, m - 1, d + idx)).toISOString().slice(0, 10)
  );
}

function makeRequest(query = ""): NextRequest {
  return new NextRequest(
    `http://localhost/api/metrics/community-engagement${query}`
  );
}

function findBadge(badges: DevTrackBadge[], id: string): DevTrackBadge {
  const badge = badges.find((b) => b.id === id);
  if (!badge) throw new Error(`Badge ${id} not found`);
  return badge;
}

describe("GET /api/metrics/community-engagement — streak badge calculation (#4278)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    mocks.getServerSession.mockResolvedValue(SESSION);
    mocks.resolveAppUser.mockResolvedValue(USER);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("does not award streak-7 when user has 7 non-consecutive freeze rows and sub-7 longest commit streak", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({
      freezes: [
        "2026-09-10",
        "2026-09-25",
        "2026-10-10",
        "2026-10-25",
        "2026-11-05",
        "2026-11-20",
        "2026-12-01",
      ],
      milestones: [],
      upsertedRows,
    });
    setupGitHubFetch({
      commitDates: ["2026-02-21", "2026-02-22", "2026-02-23"],
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    for (const id of ["streak-7", "streak-30", "streak-100"]) {
      const badge = findBadge(body.badges, id);
      expect(badge.earned).toBe(false);
      expect(badge.earnedAt).toBeNull();
    }
    expect(upsertedRows).toEqual([]);
  });

  it("does not award streak-7 when user has 7 non-consecutive freeze rows and 0 commits", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({
      freezes: [
        "2026-09-10",
        "2026-09-25",
        "2026-10-10",
        "2026-10-25",
        "2026-11-05",
        "2026-11-20",
        "2026-12-01",
      ],
      upsertedRows,
    });
    setupGitHubFetch({ commitDates: [] });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    expect(findBadge(body.badges, "streak-7").earned).toBe(false);
    expect(findBadge(body.badges, "streak-7").earnedAt).toBeNull();
    expect(upsertedRows).toEqual([]);
  });

  it("awards and persists streak-7 for a real 7-day consecutive commit streak", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({ freezes: [], upsertedRows });
    setupGitHubFetch({
      commitDates: makeDates("2026-12-03", 7),
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    const weekWarrior = findBadge(body.badges, "streak-7");
    expect(weekWarrior.earned).toBe(true);
    expect(weekWarrior.earnedAt).toEqual(expect.any(String));
    expect(findBadge(body.badges, "streak-30").earned).toBe(false);
    expect(findBadge(body.badges, "streak-100").earned).toBe(false);
    expect(upsertedRows).toEqual([
      expect.objectContaining({
        user_id: USER.id,
        badge_id: "streak-7",
      }),
    ]);
  });

  it("awards streak-7 when a freeze bridges a single missed day inside a 7-day streak", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({
      freezes: ["2026-12-06"],
      upsertedRows,
    });
    setupGitHubFetch({
      commitDates: [
        "2026-12-03",
        "2026-12-04",
        "2026-12-05",
        "2026-12-07",
        "2026-12-08",
        "2026-12-09",
      ],
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    expect(findBadge(body.badges, "streak-7").earned).toBe(true);
    expect(upsertedRows.map((r) => r.badge_id)).toEqual(["streak-7"]);
  });

  it("awards streak-30 from a past 30-day longest consecutive commit streak", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({ freezes: [], upsertedRows });
    setupGitHubFetch({
      commitDates: makeDates("2026-05-01", 30),
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    expect(findBadge(body.badges, "streak-7").earned).toBe(true);
    expect(findBadge(body.badges, "streak-30").earned).toBe(true);
    expect(findBadge(body.badges, "streak-100").earned).toBe(false);
    expect(upsertedRows.map((r) => r.badge_id)).toEqual([
      "streak-7",
      "streak-30",
    ]);
  });

  it("preserves historical streak_milestones >= 100 for streak-100", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({ freezes: [], milestones: [100], upsertedRows });
    setupGitHubFetch({ commitDates: [] });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    expect(findBadge(body.badges, "streak-7").earned).toBe(true);
    expect(findBadge(body.badges, "streak-30").earned).toBe(true);
    expect(findBadge(body.badges, "streak-100").earned).toBe(true);
  });

  it("uses the lifetime commit count for total-commit badges", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({ upsertedRows });
    setupGitHubFetch({ totalCommits: 120 });

    const res = await GET(makeRequest());
    const body = (await res.json()) as { badges: DevTrackBadge[] };
    const lifetimeCountQuery = mocks.fetchFn.mock.calls
      .map(([input]) => new URL(String(input)))
      .find(
        (url) =>
          url.pathname === "/search/commits" &&
          url.searchParams.get("per_page") === "1"
      );

    expect(res.status).toBe(200);
    expect(lifetimeCountQuery?.searchParams.get("q")).toBe("author:alice");
    expect(findBadge(body.badges, "commits-100").earned).toBe(true);
    expect(mocks.badgeCacheTtl).toHaveBeenCalledWith(3600);
  });

  it("returns 401 when unauthenticated and 404 when user is not found", async () => {
    mocks.getServerSession.mockResolvedValueOnce(null);
    expect((await GET(makeRequest())).status).toBe(401);

    mocks.resolveAppUser.mockResolvedValueOnce(null);
    setupSupabase();
    expect((await GET(makeRequest())).status).toBe(404);
  });

  it("returns 400 when an invalid timezone query param is supplied", async () => {
    setupSupabase({ timezone: "UTC" });
    const res = await GET(makeRequest("?timezone=Not/A_Zone"));
    expect(res.status).toBe(400);
  });

  it("degrades safely without awarding streak badges when commit streak fetch fails", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({
      freezes: [
        "2026-09-10",
        "2026-09-25",
        "2026-10-10",
        "2026-10-25",
        "2026-11-05",
        "2026-11-20",
        "2026-12-01",
      ],
      existingBadges: [
        { badge_id: "streak-30", earned_at: "2026-10-01T00:00:00Z" },
      ],
      upsertedRows,
    });
    setupGitHubFetch({
      commitSearchStatus: 500,
      totalCommits: 120,
    });

    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    expect(findBadge(body.badges, "streak-7").earned).toBe(false);
    expect(findBadge(body.badges, "streak-30")).toMatchObject({
      earned: true,
      earnedAt: "2026-10-01T00:00:00Z",
    });
    expect(findBadge(body.badges, "commits-100").earned).toBe(true);
    expect(upsertedRows.map((r) => r.badge_id)).toEqual(["commits-100"]);
    expect(mocks.badgeCacheTtl).toHaveBeenCalledWith(60);
  });

  it.each(["rate-limit", "network", "invalid-json", "incomplete"] as const)(
    "preserves recorded badges and uses a one-minute cache on %s (#4980)",
    async (commitCountFailure) => {
      const earnedAt = "2026-10-01T00:00:00Z";
      const upsertedRows: BadgeUpsertRow[] = [];
      setupSupabase({
        existingBadges: [{ badge_id: "commits-100", earned_at: earnedAt }],
        upsertedRows,
      });
      setupGitHubFetch({ commitCountFailure, totalPrs: 10 });

      const res = await GET(makeRequest());
      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };

      expect(findBadge(body.badges, "commits-100")).toMatchObject({
        earned: true,
        earnedAt,
      });
      expect(findBadge(body.badges, "commits-500")).toMatchObject({
        earned: false,
        earnedAt: null,
      });
      // A successful independent metric can still award a new badge.
      expect(findBadge(body.badges, "pr-10").earned).toBe(true);
      expect(upsertedRows.map((r) => r.badge_id)).toEqual(["pr-10"]);
      expect(mocks.badgeCacheTtl).toHaveBeenCalledWith(60);
    }
  );

  it("treats a genuine zero-count response as complete (#4980)", async () => {
    const upsertedRows: BadgeUpsertRow[] = [];
    setupSupabase({ upsertedRows });
    setupGitHubFetch({ totalCommits: 0 });

    const res = await GET(makeRequest());
    const body = (await res.json()) as { badges: DevTrackBadge[] };

    expect(res.status).toBe(200);
    expect(body.badges.every((badge) => !badge.earned)).toBe(true);
    expect(upsertedRows).toEqual([]);
    expect(mocks.badgeCacheTtl).toHaveBeenCalledWith(3600);
  });
});
