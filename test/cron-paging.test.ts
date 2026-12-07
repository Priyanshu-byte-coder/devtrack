/**
 * Paged cron jobs must reach every eligible user once (#4172).
 *
 * The routes write to the rows they page over, so a stub that returns the
 * same page every time can't show a page boundary moving. These tests use a
 * small in-memory `users` table that pages the way Postgres does.
 */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

type Row = { id: string } & Record<string, unknown>;

const mocks = vi.hoisted(() => ({
  from: vi.fn(),
  fetchPublicStreak: vi.fn(),
  sendStreakAtRisk: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.from },
}));

vi.mock("@/lib/public-profile-data", () => ({
  fetchPublicStreak: mocks.fetchPublicStreak,
  fetchPublicContributions: vi.fn(),
}));

vi.mock("@/lib/discord", () => ({
  sendStreakAtRisk: mocks.sendStreakAtRisk,
  sendMilestoneReached: vi.fn(),
  sendWeeklySummary: vi.fn(),
}));

vi.mock("@/lib/leaderboard", () => ({
  getLeaderboardData: vi.fn().mockResolvedValue(null),
}));

/**
 * An in-memory `users` table that pages like Postgres: rows come back in
 * storage order unless `.order("id")` asks otherwise, and an update moves the
 * row to the end of storage, as a new row version can. Rows are stored in
 * reverse id order, so a query that forgets `.order("id")` shows it. Filters
 * it can't read throw, so a route change can't silently slip past them.
 */
function usersTable(
  rows: Row[],
  rejectUpdate?: (patch: Record<string, unknown>) => boolean
) {
  const heap = rows.map((r) => ({ ...r })).reverse();

  return () => {
    const filters: Array<(r: Row) => boolean> = [];
    let byId = false;
    let offset = 0;
    let limit = Infinity;
    let patch: Record<string, unknown> | null = null;
    let returnUpdated = false;

    const run = () => {
      const hits = heap.filter((r) => filters.every((f) => f(r)));
      if (patch) {
        if (rejectUpdate?.(patch)) {
          return { data: null, error: { message: "Database write failed" } };
        }
        for (const r of hits) {
          Object.assign(r, patch);
          heap.splice(heap.indexOf(r), 1);
          heap.push(r);
        }
        return { data: returnUpdated ? hits : null, error: null };
      }
      if (byId) hits.sort((a, b) => a.id.localeCompare(b.id));
      return {
        data: hits.slice(offset, offset + limit).map((r) => ({ ...r })),
        error: null,
      };
    };

    const q = {
      select: () => {
        returnUpdated = patch !== null;
        return q;
      },
      update: (p: Record<string, unknown>) => {
        patch = p;
        return q;
      },
      eq: (col: string, v: unknown) => {
        filters.push((r) => r[col] === v);
        return q;
      },
      gt: (col: string, v: string) => {
        filters.push((r) => String(r[col]) > v);
        return q;
      },
      not: (col: string, op: string, v: unknown) => {
        if (op !== "is" || v !== null)
          throw new Error(`fake can't read .not(${col}, ${op})`);
        filters.push((r) => r[col] != null);
        return q;
      },
      or: (expr: string) => {
        const m = /^(\w+)\.is\.null,\1\.(lt|lte)\.(.+)$/.exec(expr);
        if (!m) throw new Error(`fake can't read .or(${expr})`);
        const [, col, op, cutoff] = m;
        filters.push(
          (r) =>
            r[col] == null ||
            String(r[col]) < cutoff ||
            (op === "lte" && String(r[col]) === cutoff)
        );
        return q;
      },
      order: (col: string) => {
        if (col !== "id") throw new Error(`fake can't order by ${col}`);
        byId = true;
        return q;
      },
      range: (from: number, to: number) => {
        offset = from;
        limit = to - from + 1;
        return q;
      },
      limit: (n: number) => {
        limit = n;
        return q;
      },
      then: (
        resolve: (v: unknown) => unknown,
        reject?: (e: unknown) => unknown
      ) => Promise.resolve().then(run).then(resolve, reject),
    };
    return q;
  };
}

const ids = (n: number) =>
  Array.from({ length: n }, (_, i) => `user-${String(i).padStart(3, "0")}`);

const cronRequest = (path: string) =>
  new Request(`http://localhost${path}`, {
    headers: { authorization: "Bearer secret" },
  });

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", "secret");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("GET /api/notifications/discord-sync paging", () => {
  it("alerts every due user, though each alert drops that user from the query", async () => {
    // A Wednesday, 20:00 in UTC: every user below is due a streak alert.
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-02T20:00:00Z"));
    const all = ids(120);
    mocks.from.mockImplementation(
      usersTable(
        all.map((id) => ({
          id,
          github_login: id,
          discord_webhook_url: "https://discord.com/api/webhooks/1/token",
          timezone: "UTC",
          last_discord_notification_at: null,
          discord_muted_until: null,
        }))
      )
    );
    mocks.fetchPublicStreak.mockResolvedValue({
      current: 3,
      lastCommitDate: "2026-12-01",
    });

    const { GET } = await import("@/app/api/notifications/discord-sync/route");
    const res = await GET(cronRequest("/api/notifications/discord-sync"));

    expect(res.status).toBe(200);
    const alerted = mocks.sendStreakAtRisk.mock.calls.map(([, login]) => login);
    expect(alerted.sort()).toEqual(all);
  });
});

describe("GET /api/cron/weekly-digest paging", () => {
  it("emails every opted-in user once, though each send rewrites that user's row", async () => {
    vi.stubEnv("NEXTAUTH_SECRET", "test-secret");
    vi.stubEnv("RESEND_API_KEY", "resend-key");
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, status: 200 });
    vi.stubGlobal("fetch", fetchMock);
    const all = ids(80);
    mocks.from.mockImplementation(
      usersTable(
        all.map((id) => ({
          id,
          github_login: id,
          email: `${id}@example.com`,
          timezone: "UTC",
          weekly_digest_opt_in: true,
          last_digest_sent_at: null,
        }))
      )
    );

    const { GET } = await import("@/app/api/cron/weekly-digest/route");
    const res = await GET(cronRequest("/api/cron/weekly-digest"));

    expect(res.status).toBe(200);
    const sentTo = fetchMock.mock.calls.map(
      ([, init]) => JSON.parse(init.body).to
    );
    expect(sentTo.sort()).toEqual(all.map((id) => `${id}@example.com`));
  });
});

describe("GET /api/cron/weekly-digest delivery claims", () => {
  const digestRequest = () => cronRequest("/api/cron/weekly-digest");
  const subscriber = {
    id: "user-001",
    github_login: "alice",
    email: "alice@example.com",
    weekly_digest_opt_in: true,
    last_digest_sent_at: null,
    weekly_digest_claimed_at: null,
  };

  beforeEach(() => {
    vi.stubEnv("DIGEST_UNSUBSCRIBE_SECRET", "test-unsubscribe-secret");
    vi.stubEnv("RESEND_API_KEY", "test-resend-key");
    vi.stubEnv("GITHUB_TOKEN", "");
    mocks.from.mockImplementation(usersTable([subscriber]));
  });

  it("sends only once when two runs read the same eligible subscriber", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/cron/weekly-digest/route");

    const responses = await Promise.all([
      GET(digestRequest()),
      GET(digestRequest()),
    ]);
    const results = await Promise.all(
      responses.map((response) => response.json())
    );

    expect(results.map((result) => result.emailsSent).sort()).toEqual([0, 1]);
    expect(results.map((result) => result.skippedCount).sort()).toEqual([0, 1]);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("can retry on the next run after Resend rejects a delivery", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("Invalid recipient", { status: 422 }))
      .mockResolvedValueOnce(new Response());
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/cron/weekly-digest/route");

    const rejected = await GET(digestRequest());
    expect(await rejected.json()).toMatchObject({
      emailsFailed: 1,
      emailsSent: 0,
    });

    const retried = await GET(digestRequest());
    expect(await retried.json()).toMatchObject({
      emailsFailed: 0,
      emailsSent: 1,
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps the delivery claimed if the send succeeds but recording it fails", async () => {
    mocks.from.mockImplementation(
      usersTable([subscriber], (patch) => Boolean(patch.last_digest_sent_at))
    );
    const fetchMock = vi.fn().mockResolvedValue(new Response());
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/cron/weekly-digest/route");

    const delivered = await GET(digestRequest());
    expect(await delivered.json()).toMatchObject({ emailsSent: 1 });

    const rerun = await GET(digestRequest());
    expect(await rerun.json()).toMatchObject({
      emailsSent: 0,
      skippedCount: 1,
    });
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("does not resend while delivery is uncertain and resumes after the cooldown", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-07T09:00:00Z"));
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Connection closed before response"))
      .mockResolvedValueOnce(new Response());
    vi.stubGlobal("fetch", fetchMock);
    const { GET } = await import("@/app/api/cron/weekly-digest/route");

    const uncertain = await GET(digestRequest());
    expect(await uncertain.json()).toMatchObject({
      emailsFailed: 1,
      emailsSent: 0,
    });

    const rerun = await GET(digestRequest());
    expect(await rerun.json()).toMatchObject({
      emailsSent: 0,
      skippedCount: 1,
    });
    expect(fetchMock).toHaveBeenCalledOnce();

    vi.setSystemTime(new Date("2026-12-13T09:00:00Z"));
    const nextDigest = await GET(digestRequest());
    expect(await nextDigest.json()).toMatchObject({ emailsSent: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
