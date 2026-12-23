import "./setup";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
  githubRequest: vi.fn(),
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
vi.mock("@/lib/github-request", () => ({
  githubRequest: mocks.githubRequest,
}));

import {
  GET,
  type DevTrackBadge,
} from "@/app/api/metrics/community-engagement/route";

const SESSION = {
  githubId: "gh-3713",
  githubLogin: "alice",
  accessToken: "tok-alice",
};
const USER = { id: "user-uuid-3713" };

const BADGE_IDS = [
  "streak-7",
  "streak-30",
  "streak-100",
  "commits-100",
  "commits-500",
  "first-open-source-pr",
  "open-source-10",
  "review-master",
  "issue-closer-25",
  "pr-10",
];

interface BadgeUpsertRow {
  user_id: string;
  badge_id: string;
  earned_at: string;
}

type DbError = { message: string; code?: string } | null;

interface SupabaseSetupOptions {
  freezes?: string[];
  timezone?: string | null;
  milestones?: number[];
  existingBadges?: Array<{ badge_id: string; earned_at: string }>;
  upsertedRows?: BadgeUpsertRow[];
  /** Errors returned alongside the data for each table read. */
  errors?: Partial<
    Record<
      "streak_freezes" | "users" | "streak_milestones" | "devtrack_badges",
      DbError
    >
  >;
  /** When set, the devtrack_badges upsert resolves with this error. */
  upsertError?: DbError;
  upsertSpy?: (rows: BadgeUpsertRow[], options?: unknown) => void;
}

function setupSupabase({
  freezes = [],
  timezone = "UTC",
  milestones = [],
  existingBadges = [],
  upsertedRows = [],
  errors = {},
  upsertError = null,
  upsertSpy,
}: SupabaseSetupOptions = {}) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "streak_freezes") {
      return {
        select: () => ({
          eq: () => ({
            gte: async () => ({
              data: errors.streak_freezes
                ? null
                : freezes.map((freeze_date) => ({ freeze_date })),
              error: errors.streak_freezes ?? null,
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
              data: errors.users ? null : { timezone },
              error: errors.users ?? null,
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
                data: errors.streak_milestones ? null : sorted.slice(0, n),
                error: errors.streak_milestones ?? null,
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
            data: errors.devtrack_badges ? null : existingBadges,
            error: errors.devtrack_badges ?? null,
          }),
        }),
        upsert: vi.fn(async (rows: BadgeUpsertRow[], options?: unknown) => {
          upsertSpy?.(rows, options);
          if (upsertError) return { error: upsertError };
          upsertedRows.push(...rows);
          return { error: null };
        }),
      };
    }

    throw new Error("Unexpected table: " + table);
  });
}

type GitHubFailure =
  | { kind: "status"; status: number; headers?: Record<string, string> }
  | { kind: "reject"; error: Error }
  | { kind: "bad-json" };

interface GitHubSetupOptions {
  /** Contribution days (YYYY-MM-DD) returned by the streak calendar. */
  streakDays?: string[];
  totalCommits?: number;
  totalPrs?: number;
  totalReviews?: number;
  openSourcePrs?: number;
  issuesClosed?: number;
  /** Failure applied to the streak calendar (GraphQL StreakDays) request. */
  streakFailure?: GitHubFailure;
  /** Failure applied to every REST search request (counts). */
  searchFailure?: GitHubFailure;
  /** Failure applied only to search requests whose query contains this text. */
  searchFailureFor?: { match: string; failure: GitHubFailure };
}

function failureResponse(failure: GitHubFailure): Response {
  if (failure.kind === "bad-json") {
    return new Response("<html>not json</html>", {
      status: 200,
      headers: { "content-type": "text/html" },
    });
  }
  if (failure.kind === "status") {
    return new Response(JSON.stringify({ message: "failure" }), {
      status: failure.status,
      headers: {
        "content-type": "application/json",
        ...(failure.headers ?? {}),
      },
    });
  }
  throw failure.error;
}

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function setupGitHub({
  streakDays = [],
  totalCommits = 0,
  totalPrs = 0,
  totalReviews = 0,
  openSourcePrs = 0,
  issuesClosed = 0,
  streakFailure,
  searchFailure,
  searchFailureFor,
}: GitHubSetupOptions = {}) {
  mocks.githubRequest.mockImplementation(
    async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      const body = typeof init?.body === "string" ? init.body : "";

      if (url.endsWith("/graphql") && body.includes("query StreakDays")) {
        if (streakFailure) return failureResponse(streakFailure);
        return jsonResponse({
          data: {
            user: {
              year: {
                contributionCalendar: {
                  weeks: [
                    {
                      contributionDays: streakDays.map((date) => ({
                        date,
                        contributionCount: 1,
                      })),
                    },
                  ],
                },
                commitContributionsByRepository: [],
              },
            },
          },
        });
      }

      if (url.includes("/search/")) {
        const query = new URL(url).searchParams.get("q") ?? "";
        if (searchFailure) return failureResponse(searchFailure);
        if (searchFailureFor && query.includes(searchFailureFor.match)) {
          return failureResponse(searchFailureFor.failure);
        }
        let count = 0;
        if (url.includes("/search/commits")) count = totalCommits;
        else if (query.includes("reviewed-by:")) count = totalReviews;
        else if (query.includes("-user:")) count = openSourcePrs;
        else if (query.includes("type:pr")) count = totalPrs;
        else if (query.includes("type:issue")) count = issuesClosed;
        return jsonResponse({ total_count: count });
      }

      throw new Error("Unexpected GitHub URL: " + url);
    }
  );
}

function makeDates(startIso: string, count: number): string[] {
  const [y, m, d] = startIso.split("-").map(Number);
  return Array.from({ length: count }, (_, idx) =>
    new Date(Date.UTC(y, m - 1, d + idx)).toISOString().slice(0, 10)
  );
}

let requestCount = 0;
function makeRequest(query = "refresh=1"): NextRequest {
  // Bypass the metrics cache by default so each test sees fresh computation.
  const qs = query ? "?" + query : "";
  return new NextRequest(
    "http://localhost/api/metrics/community-engagement" + qs
  );
}

function earnedIds(badges: DevTrackBadge[]): string[] {
  return badges.filter((b) => b.earned).map((b) => b.id);
}

function findBadge(badges: DevTrackBadge[], id: string): DevTrackBadge {
  const badge = badges.find((b) => b.id === id);
  if (!badge) throw new Error("Badge " + id + " not found");
  return badge;
}

describe("GET /api/metrics/community-engagement (#3713)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-09T12:00:00Z"));
    requestCount++;
    mocks.getServerSession.mockResolvedValue(SESSION);
    mocks.resolveAppUser.mockResolvedValue(USER);
    setupSupabase();
    setupGitHub();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("authentication and user resolution", () => {
    it("returns 401 when there is no session", async () => {
      mocks.getServerSession.mockResolvedValue(null);

      const res = await GET(makeRequest());

      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
      expect(mocks.resolveAppUser).not.toHaveBeenCalled();
      expect(mocks.githubRequest).not.toHaveBeenCalled();
      expect(mocks.supabaseFrom).not.toHaveBeenCalled();
    });

    it.each([
      ["accessToken", { ...SESSION, accessToken: undefined }],
      ["githubId", { ...SESSION, githubId: undefined }],
      ["githubLogin", { ...SESSION, githubLogin: "" }],
    ])(
      "returns 401 when the session is missing %s",
      async (_field, session) => {
        mocks.getServerSession.mockResolvedValue(session);

        const res = await GET(makeRequest());

        expect(res.status).toBe(401);
        expect(await res.json()).toEqual({ error: "Unauthorized" });
      }
    );

    it("returns 404 when the session user has no app user row", async () => {
      mocks.resolveAppUser.mockResolvedValue(null);

      const res = await GET(makeRequest());

      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "User not found" });
      expect(mocks.resolveAppUser).toHaveBeenCalledWith(
        SESSION.githubId,
        SESSION.githubLogin
      );
      expect(mocks.githubRequest).not.toHaveBeenCalled();
    });

    it("returns 400 for an invalid timezone query parameter", async () => {
      const res = await GET(makeRequest("refresh=1&timezone=Not/A_Zone"));

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid timezone" });
      expect(mocks.githubRequest).not.toHaveBeenCalled();
    });
  });

  describe("happy path", () => {
    it("returns 200 with every badge unearned for a user with no activity", async () => {
      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(Object.keys(body)).toEqual(["badges"]);
      expect(body.badges.map((b) => b.id)).toEqual(BADGE_IDS);
      for (const badge of body.badges) {
        expect(badge).toEqual({
          id: badge.id,
          title: expect.any(String),
          description: expect.any(String),
          emoji: expect.any(String),
          earned: false,
          earnedAt: null,
        });
        expect(badge.title.length).toBeGreaterThan(0);
      }
    });

    it("awards and persists the badges the user's GitHub stats qualify for", async () => {
      const upsertedRows: BadgeUpsertRow[] = [];
      const upsertSpy = vi.fn();
      setupSupabase({ upsertedRows, upsertSpy });
      setupGitHub({
        streakDays: makeDates("2026-12-03", 7),
        totalCommits: 120,
        totalPrs: 12,
        totalReviews: 55,
        openSourcePrs: 3,
        issuesClosed: 30,
      });

      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(earnedIds(body.badges)).toEqual([
        "streak-7",
        "commits-100",
        "first-open-source-pr",
        "review-master",
        "issue-closer-25",
        "pr-10",
      ]);
      const now = new Date("2026-12-09T12:00:00Z").toISOString();
      for (const badge of body.badges) {
        expect(badge.earnedAt).toBe(badge.earned ? now : null);
      }
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      expect(upsertSpy.mock.calls[0][1]).toEqual({
        onConflict: "user_id,badge_id",
      });
      expect(upsertedRows.map((r) => r.badge_id)).toEqual([
        "streak-7",
        "commits-100",
        "first-open-source-pr",
        "review-master",
        "issue-closer-25",
        "pr-10",
      ]);
      expect(upsertedRows.every((r) => r.user_id === USER.id)).toBe(true);
    });

    it("keeps the stored earned_at for badges that were already earned and does not re-upsert them", async () => {
      const upsertSpy = vi.fn();
      setupSupabase({
        existingBadges: [
          { badge_id: "commits-100", earned_at: "2026-01-02T03:04:05.000Z" },
        ],
        upsertSpy,
      });
      setupGitHub({ totalCommits: 150, totalPrs: 10 });

      const res = await GET(makeRequest());
      const body = (await res.json()) as { badges: DevTrackBadge[] };

      expect(res.status).toBe(200);
      expect(findBadge(body.badges, "commits-100").earnedAt).toBe(
        "2026-01-02T03:04:05.000Z"
      );
      expect(findBadge(body.badges, "pr-10").earnedAt).toBe(
        "2026-12-09T12:00:00.000Z"
      );
      expect(upsertSpy).toHaveBeenCalledTimes(1);
      expect(
        (upsertSpy.mock.calls[0][0] as BadgeUpsertRow[]).map((r) => r.badge_id)
      ).toEqual(["pr-10"]);
    });

    it("does not write to devtrack_badges when nothing new was earned", async () => {
      const upsertSpy = vi.fn();
      setupSupabase({ upsertSpy });

      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      expect(upsertSpy).not.toHaveBeenCalled();
    });

    it("sends the session token to GitHub and scopes searches to the session login", async () => {
      await GET(makeRequest());

      const searchCalls = mocks.githubRequest.mock.calls.filter(([input]) =>
        String(input).includes("/search/")
      );
      expect(searchCalls.length).toBe(5);
      for (const [input, init] of searchCalls) {
        const headers = new Headers((init as RequestInit).headers);
        expect(headers.get("Authorization")).toBe(
          "Bearer " + SESSION.accessToken
        );
        expect(new URL(String(input)).searchParams.get("q")).toContain("alice");
      }
    });

    it("accepts a valid timezone query parameter", async () => {
      const res = await GET(makeRequest("refresh=1&timezone=Asia/Kolkata"));

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(body.badges).toHaveLength(BADGE_IDS.length);
    });
  });

  describe("Supabase failures", () => {
    const dbError = { message: "connection failure", code: "08006" };

    it("still returns 200 with computed badges when the devtrack_badges read fails", async () => {
      setupSupabase({ errors: { devtrack_badges: dbError } });
      setupGitHub({ totalCommits: 100 });

      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(body.badges).toHaveLength(BADGE_IDS.length);
      expect(findBadge(body.badges, "commits-100").earned).toBe(true);
    });

    it("still returns 200 when the streak_milestones read fails", async () => {
      setupSupabase({
        milestones: [100],
        errors: { streak_milestones: dbError },
      });

      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(findBadge(body.badges, "streak-100").earned).toBe(false);
    });

    it("still returns 200 when the streak_freezes and users reads fail", async () => {
      setupSupabase({
        errors: { streak_freezes: dbError, users: dbError },
      });
      setupGitHub({ totalPrs: 10 });

      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(findBadge(body.badges, "pr-10").earned).toBe(true);
    });

    it("still returns the badges when persisting newly earned badges fails", async () => {
      setupSupabase({ upsertError: { message: "upsert failed" } });
      setupGitHub({ issuesClosed: 25 });

      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(findBadge(body.badges, "issue-closer-25").earned).toBe(true);
    });
  });

  describe("GitHub failures", () => {
    it.each([
      [
        "403 rate limit",
        {
          kind: "status",
          status: 403,
          headers: { "x-ratelimit-remaining": "0" },
        } as GitHubFailure,
      ],
      [
        "429 too many requests",
        { kind: "status", status: 429 } as GitHubFailure,
      ],
      ["500 server error", { kind: "status", status: 500 } as GitHubFailure],
      [
        "network rejection",
        {
          kind: "reject",
          error: new TypeError("fetch failed"),
        } as GitHubFailure,
      ],
    ])(
      "returns 200 with zero GitHub counts on a %s from search",
      async (_name, failure) => {
        setupGitHub({
          streakDays: makeDates("2026-12-03", 7),
          totalCommits: 600,
          totalPrs: 20,
          searchFailure: failure,
        });

        const res = await GET(makeRequest());

        expect(res.status).toBe(200);
        const body = (await res.json()) as { badges: DevTrackBadge[] };
        expect(body.badges).toHaveLength(BADGE_IDS.length);
        // Count-based badges can't be earned without counts...
        for (const id of ["commits-100", "commits-500", "pr-10"]) {
          expect(findBadge(body.badges, id).earned).toBe(false);
        }
        // ...but the streak, which comes from the calendar, still counts.
        expect(findBadge(body.badges, "streak-7").earned).toBe(true);
      }
    );

    it("treats only the failing search as zero when a single GitHub search fails", async () => {
      setupGitHub({
        totalReviews: 80,
        totalPrs: 11,
        searchFailureFor: {
          match: "reviewed-by:",
          failure: { kind: "status", status: 403 },
        },
      });

      const res = await GET(makeRequest());
      const body = (await res.json()) as { badges: DevTrackBadge[] };

      expect(res.status).toBe(200);
      expect(findBadge(body.badges, "review-master").earned).toBe(false);
      expect(findBadge(body.badges, "pr-10").earned).toBe(true);
    });

    it("treats a search response without total_count as zero", async () => {
      mocks.githubRequest.mockImplementation(async (input: string | URL) => {
        const url = String(input);
        if (url.includes("/search/")) return jsonResponse({});
        return jsonResponse({ data: { user: null } });
      });

      const res = await GET(makeRequest());

      expect(res.status).toBe(200);
      const body = (await res.json()) as { badges: DevTrackBadge[] };
      expect(earnedIds(body.badges)).toEqual([]);
    });

    it.each([
      ["rate limit", { kind: "status", status: 403 } as GitHubFailure],
      ["server error", { kind: "status", status: 502 } as GitHubFailure],
      [
        "network rejection",
        {
          kind: "reject",
          error: new TypeError("fetch failed"),
        } as GitHubFailure,
      ],
    ])(
      "degrades safely when the streak calendar fails with a %s",
      async (_name, failure) => {
        const upsertedRows: BadgeUpsertRow[] = [];
        setupSupabase({ milestones: [30], upsertedRows });
        setupGitHub({
          streakDays: makeDates("2026-12-03", 7),
          totalCommits: 100,
          streakFailure: failure,
        });

        const res = await GET(makeRequest());

        expect(res.status).toBe(200);
        const body = (await res.json()) as { badges: DevTrackBadge[] };
        expect(body.badges).toHaveLength(BADGE_IDS.length);
        expect(findBadge(body.badges, "commits-100").earned).toBe(true);
      }
    );
  });

  describe("caching", () => {
    it("serves a cached badge list on a repeat request and recomputes when refresh is requested", async () => {
      mocks.resolveAppUser.mockResolvedValue({
        id: "user-cache-" + requestCount,
      });
      setupGitHub({ totalCommits: 100 });

      const first = await GET(makeRequest(""));
      expect(first.status).toBe(200);
      const callsAfterFirst = mocks.githubRequest.mock.calls.length;
      expect(callsAfterFirst).toBeGreaterThan(0);

      const second = await GET(makeRequest(""));
      expect(second.status).toBe(200);
      expect(await second.json()).toEqual(await first.json());
      expect(mocks.githubRequest.mock.calls.length).toBe(callsAfterFirst);

      setupGitHub({ totalCommits: 0 });
      const refreshed = await GET(makeRequest("refresh=1"));
      const body = (await refreshed.json()) as { badges: DevTrackBadge[] };
      expect(mocks.githubRequest.mock.calls.length).toBeGreaterThan(
        callsAfterFirst
      );
      expect(findBadge(body.badges, "commits-100").earned).toBe(false);
    });
  });
});
