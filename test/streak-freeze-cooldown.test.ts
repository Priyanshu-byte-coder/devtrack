import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type FreezeRow = { user_id: string; freeze_date: string };
let rows: FreezeRow[] = [];

vi.mock("@/lib/server-session", () => ({
  getServerSession: async () => ({ githubId: "1", githubLogin: "alice" }),
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: async () => ({ id: "u1" }),
}));
const cacheDelete = vi.fn(async (_key: string) => {});
vi.mock("@/lib/metrics-cache", () => ({
  cacheDelete: (key: string) => cacheDelete(key),
  isMetricsCacheBypassed: () => false,
  METRICS_CACHE_TTL_SECONDS: { streak: 1 },
  metricsCacheKey: () => "key",
  withMetricsCache: async (_options: unknown, load: () => unknown) => load(),
}));

// A tiny in-memory stand-in for the streak_freezes table that honours the
// eq / gte / lt filters, ordering and limit the route relies on.
vi.mock("@/lib/supabase", () => {
  function from(table: string) {
    const filters: Array<[string, string, string]> = [];
    let descending = false;
    let max = Infinity;
    let mode: "select" | "delete" = "select";
    let upserted: FreezeRow | null = null;

    const matching = () =>
      rows
        .filter((row) =>
          filters.every(([op, column, value]) => {
            const cell = (row as Record<string, string>)[column];
            if (op === "eq") return cell === value;
            if (op === "gte") return cell >= value;
            return cell < value;
          })
        )
        .sort((a, b) =>
          descending
            ? b.freeze_date.localeCompare(a.freeze_date)
            : a.freeze_date.localeCompare(b.freeze_date)
        )
        .slice(0, max);

    const api: Record<string, unknown> = {
      select: () => api,
      delete: () => ((mode = "delete"), api),
      eq: (column: string, value: string) => (
        filters.push(["eq", column, value]),
        api
      ),
      gte: (column: string, value: string) => (
        filters.push(["gte", column, value]),
        api
      ),
      lt: (column: string, value: string) => (
        filters.push(["lt", column, value]),
        api
      ),
      order: (_column: string, options?: { ascending?: boolean }) => (
        (descending = options?.ascending === false),
        api
      ),
      limit: (n: number) => ((max = n), api),
      single: async () =>
        table === "users"
          ? { data: { timezone: "UTC" }, error: null }
          : { data: upserted, error: null },
      maybeSingle: async () => {
        const [first] = matching();
        return { data: first ? { id: "row" } : null, error: null };
      },
      upsert: (row: FreezeRow) => {
        if (
          !rows.some(
            (r) =>
              r.user_id === row.user_id && r.freeze_date === row.freeze_date
          )
        )
          rows.push(row);
        upserted = row;
        return api;
      },
      then: (resolve: (value: unknown) => void) => {
        if (mode === "delete") {
          const doomed = new Set(matching());
          rows = rows.filter((row) => !doomed.has(row));
          return resolve({ error: null });
        }
        const found = matching();
        return resolve({ data: found, count: found.length, error: null });
      },
    };
    return api;
  }
  return { supabaseAdmin: { from } };
});

import { DELETE, GET, POST } from "@/app/api/streak/freeze/route";
import { calculateStreakFromDates } from "@/lib/streak";

function setDay(day: number) {
  vi.setSystemTime(new Date(Date.UTC(2026, 10, day, 12)));
}

describe("POST /api/streak/freeze cooldown", () => {
  beforeEach(() => {
    rows = [];
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  const get = async () =>
    (
      await GET(new Request("http://localhost/api/streak/freeze") as never)
    ).json();
  const post = () =>
    POST(new Request("http://localhost/api/streak/freeze") as never);
  const del = () =>
    DELETE(new Request("http://localhost/api/streak/freeze") as never);

  it("accepts the first freeze", async () => {
    setDay(1);
    const res = await post();
    expect(res.status).toBe(201);
  });

  it("rejects a freeze the day after one, and says when the next is allowed", async () => {
    setDay(1);
    await post();
    setDay(2);
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toMatchObject({
      code: "freeze_cooldown",
      next_available: "2026-11-08",
    });
    expect(rows).toHaveLength(1);
  });

  it("rejects a freeze six days after one", async () => {
    setDay(1);
    await post();
    setDay(7);
    expect((await post()).status).toBe(409);
  });

  it("allows a freeze seven days after one", async () => {
    setDay(1);
    await post();
    setDay(8);
    expect((await post()).status).toBe(201);
  });

  it("keeps a repeat request on the same day idempotent, without a new freeze", async () => {
    setDay(1);
    await post();
    const res = await post();
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ already_existed: true });
    expect(rows).toHaveLength(1);
  });

  it("lets a user cancel today's freeze and apply it again", async () => {
    setDay(1);
    await post();
    await del();
    expect(rows).toHaveLength(0);
    expect((await post()).status).toBe(201);
  });

  it("counts the cooldown across a month boundary", async () => {
    vi.setSystemTime(new Date("2026-10-30T12:00:00Z"));
    await post();
    vi.setSystemTime(new Date("2026-11-05T12:00:00Z"));
    expect((await post()).status).toBe(409);
    vi.setSystemTime(new Date("2026-11-06T12:00:00Z"));
    expect((await post()).status).toBe(201);
  });

  it("cannot be used every day to hold a streak with no commits", async () => {
    for (let day = 1; day <= 30; day++) {
      setDay(day);
      await post();
    }

    // One freeze per week: days 1, 8, 15, 22 and 29.
    expect(rows.map((row) => row.freeze_date)).toEqual([
      "2026-11-01",
      "2026-11-08",
      "2026-11-15",
      "2026-11-22",
      "2026-11-29",
    ]);

    const streak = calculateStreakFromDates(
      new Set(),
      new Set(rows.map((row) => row.freeze_date)),
      "UTC"
    );
    expect(streak.current).toBe(1);
  });
});

describe("GET /api/streak/freeze cooldown status", () => {
  beforeEach(() => {
    rows = [];
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  const get = async () =>
    (
      await GET(new Request("http://localhost/api/streak/freeze") as never)
    ).json();
  const post = () =>
    POST(new Request("http://localhost/api/streak/freeze") as never);
  const del = () =>
    DELETE(new Request("http://localhost/api/streak/freeze") as never);

  it("reports no cooldown for a user who never froze", async () => {
    setDay(1);
    expect(await get()).toEqual({
      hasFreeze: false,
      freezeDate: null,
      nextAvailable: null,
    });
  });

  it("reports the next available date while today's freeze is active", async () => {
    setDay(1);
    await post();
    expect(await get()).toEqual({
      hasFreeze: true,
      freezeDate: "2026-11-01",
      nextAvailable: "2026-11-08",
    });
  });

  it("keeps reporting the cooldown after the freeze day has passed", async () => {
    setDay(1);
    await post();
    setDay(4);
    expect(await get()).toEqual({
      hasFreeze: false,
      freezeDate: null,
      nextAvailable: "2026-11-08",
    });
  });

  it("clears the cooldown on the day a new freeze is allowed", async () => {
    setDay(1);
    await post();
    setDay(8);
    expect(await get()).toMatchObject({ nextAvailable: null });
  });

  it("drops the cached status when a freeze is applied or cancelled", async () => {
    cacheDelete.mockClear();
    setDay(1);
    await post();
    expect(cacheDelete).toHaveBeenCalledTimes(1);
    await del();
    expect(cacheDelete).toHaveBeenCalledTimes(2);
    // A rejected attempt changes nothing, so the cache is left alone.
    await post();
    cacheDelete.mockClear();
    setDay(2);
    await post();
    expect(cacheDelete).not.toHaveBeenCalled();
  });

  it("clears the cooldown again once the freeze is cancelled", async () => {
    setDay(1);
    await post();
    await del();
    expect(await get()).toMatchObject({
      hasFreeze: false,
      nextAvailable: null,
    });
  });
});
