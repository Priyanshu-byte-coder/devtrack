import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { DELETE, GET, POST } from "@/app/api/streak/freeze/route";
import { invalidateUserMetricsCache } from "@/lib/metrics-cache";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

function makeRequest(
  method: "GET" | "POST" | "DELETE" = "GET",
  query = ""
): NextRequest {
  return new NextRequest(`http://localhost/api/streak/freeze${query}`, {
    method,
  });
}

type DbState = {
  userTimezone: string | null;
  userQueryError?: { message: string } | null;
  freezes: Array<{ id: string; user_id: string; freeze_date: string }>;
  pendingQueryError?: { message: string } | null;
  recentQueryError?: { message: string } | null;
  existingQueryError?: { message: string } | null;
  countQueryError?: { message: string } | null;
  upsertError?: { message: string } | null;
  deleteError?: { message: string } | null;
  freezeQueries: number;
};

function setupSupabaseMock(state: DbState) {
  const captured = {
    upsertRows: [] as Array<{ user_id: string; freeze_date: string }>,
    deleteDates: [] as string[],
  };

  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi
              .fn()
              .mockResolvedValue(
                state.userQueryError
                  ? { data: null, error: state.userQueryError }
                  : { data: { timezone: state.userTimezone }, error: null }
              ),
          }),
        }),
      };
    }

    if (table === "streak_freezes") {
      const filters: Array<[string, string, string]> = [];
      let descending = false;
      let isOrdered = false;
      let max = Infinity;
      let mode: "select" | "delete" = "select";
      let isCountHead = false;
      let upserted: {
        id: string;
        user_id: string;
        freeze_date: string;
      } | null = null;

      const matching = () =>
        state.freezes
          .filter((row) =>
            filters.every(([op, col, val]) => {
              const cell = row[col as keyof typeof row];
              if (op === "eq") return cell === val;
              if (op === "gte") return cell >= val;
              return cell < val;
            })
          )
          .sort((a, b) =>
            descending
              ? b.freeze_date.localeCompare(a.freeze_date)
              : a.freeze_date.localeCompare(b.freeze_date)
          )
          .slice(0, max);

      const api: Record<string, unknown> = {
        select: (_cols?: string, opts?: { count?: string; head?: boolean }) => {
          isCountHead = Boolean(opts?.head);
          return api;
        },
        delete: () => {
          mode = "delete";
          return api;
        },
        eq: (col: string, val: string) => {
          filters.push(["eq", col, val]);
          return api;
        },
        gte: (col: string, val: string) => {
          filters.push(["gte", col, val]);
          return api;
        },
        lt: (col: string, val: string) => {
          filters.push(["lt", col, val]);
          return api;
        },
        order: (_col: string, opts?: { ascending?: boolean }) => {
          isOrdered = true;
          descending = opts?.ascending === false;
          return api;
        },
        limit: (n: number) => {
          max = n;
          return api;
        },
        maybeSingle: async () => {
          if (state.existingQueryError) {
            return { data: null, error: state.existingQueryError };
          }
          const [first] = matching();
          return { data: first ? { id: first.id } : null, error: null };
        },
        single: async () => {
          if (state.upsertError) {
            return { data: null, error: state.upsertError };
          }
          return { data: upserted, error: null };
        },
        upsert: (row: { user_id: string; freeze_date: string }) => {
          captured.upsertRows.push(row);
          const created = {
            id: `freeze-${state.freezes.length + 1}`,
            ...row,
          };
          upserted = created;
          if (
            !state.upsertError &&
            !state.freezes.some(
              (f) =>
                f.user_id === row.user_id && f.freeze_date === row.freeze_date
            )
          ) {
            state.freezes.push(created);
          }
          return api;
        },
        then: (resolve: (value: unknown) => void) => {
          if (mode === "delete") {
            const freezeFilter = filters.find(
              ([op, col]) => op === "eq" && col === "freeze_date"
            );
            if (freezeFilter) captured.deleteDates.push(freezeFilter[2]);
            if (state.deleteError) {
              return resolve({ error: state.deleteError });
            }
            const doomed = new Set(matching());
            state.freezes = state.freezes.filter((row) => !doomed.has(row));
            return resolve({ error: null });
          }

          if (!isCountHead) state.freezeQueries += 1;
          if (isCountHead && state.countQueryError) {
            return resolve({
              data: null,
              count: null,
              error: state.countQueryError,
            });
          }
          const hasLt = filters.some(([op]) => op === "lt");
          if (!isCountHead && !isOrdered && state.pendingQueryError) {
            return resolve({
              data: null,
              count: null,
              error: state.pendingQueryError,
            });
          }
          if (!isCountHead && isOrdered && !hasLt && state.recentQueryError) {
            return resolve({
              data: null,
              count: null,
              error: state.recentQueryError,
            });
          }
          const found = matching();
          return resolve({ data: found, count: found.length, error: null });
        },
      };

      return api;
    }

    throw new Error(`Unexpected table: ${table}`);
  });

  return captured;
}

describe("/api/streak/freeze timezone alignment", () => {
  let dbState: DbState;

  beforeEach(async () => {
    vi.clearAllMocks();
    await invalidateUserMetricsCache("user-1");

    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "octocat",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });

    dbState = {
      userTimezone: "UTC",
      freezes: [],
      freezeQueries: 0,
    };
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns 400 when an invalid browser timezone query parameter is provided", async () => {
    setupSupabaseMock(dbState);

    for (const [method, handler] of [
      ["GET", GET],
      ["POST", POST],
      ["DELETE", DELETE],
    ] as const) {
      const res = await handler(makeRequest(method, "?timezone=Invalid/Zone"));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid timezone" });
    }
  });

  it("uses browser timezone fallback when saved timezone is UTC or null", async () => {
    vi.useFakeTimers();
    // 2026-12-04T05:00:00Z is 2026-12-03T21:00:00-08:00 in America/Los_Angeles
    vi.setSystemTime(new Date("2026-12-04T05:00:00.000Z"));

    for (const savedTz of ["UTC", null] as const) {
      await invalidateUserMetricsCache("user-1");
      dbState.userTimezone = savedTz;
      dbState.freezes = [];
      const captured = setupSupabaseMock(dbState);

      const postRes = await POST(
        makeRequest("POST", "?timezone=America/Los_Angeles")
      );
      expect(postRes.status).toBe(201);
      expect(captured.upsertRows).toEqual([
        { user_id: "user-1", freeze_date: "2026-12-03" },
      ]);

      const getRes = await GET(
        makeRequest("GET", "?timezone=America/Los_Angeles")
      );
      expect(getRes.status).toBe(200);
      expect(await getRes.json()).toEqual({
        hasFreeze: true,
        freezeDate: "2026-12-03",
        nextAvailable: "2026-12-10",
      });

      const delRes = await DELETE(
        makeRequest("DELETE", "?timezone=America/Los_Angeles")
      );
      expect(delRes.status).toBe(200);
      expect(captured.deleteDates).toEqual(["2026-12-03"]);
    }
  });

  it("keeps saved non-UTC account timezone authoritative over browser timezone and invalid query param", async () => {
    vi.useFakeTimers();
    // 2026-12-03T16:00:00Z is 2026-12-04 in Asia/Tokyo, 2026-12-03 in America/Los_Angeles
    vi.setSystemTime(new Date("2026-12-03T16:00:00.000Z"));
    dbState.userTimezone = "Asia/Tokyo";
    const captured = setupSupabaseMock(dbState);

    const postRes = await POST(
      makeRequest("POST", "?timezone=America/Los_Angeles")
    );
    expect(postRes.status).toBe(201);
    expect(captured.upsertRows).toEqual([
      { user_id: "user-1", freeze_date: "2026-12-04" },
    ]);

    const getRes = await GET(makeRequest("GET", "?timezone=Invalid/Zone"));
    expect(getRes.status).toBe(200);
  });

  it("also invalidates UTC fallback cache key when browser timezone is used", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    setupSupabaseMock(dbState);

    const utcInitial = await GET(makeRequest("GET"));
    expect(await utcInitial.json()).toEqual({
      hasFreeze: false,
      freezeDate: null,
      nextAvailable: null,
    });

    const applied = await POST(
      makeRequest("POST", "?timezone=America/New_York")
    );
    expect(applied.status).toBe(201);

    const utcAfterPost = await GET(makeRequest("GET"));
    expect(await utcAfterPost.json()).toEqual({
      hasFreeze: true,
      freezeDate: "2026-12-04",
      nextAvailable: "2026-12-11",
    });

    const deleted = await DELETE(
      makeRequest("DELETE", "?timezone=America/New_York")
    );
    expect(deleted.status).toBe(200);

    const utcAfterDelete = await GET(makeRequest("GET"));
    expect(await utcAfterDelete.json()).toEqual({
      hasFreeze: false,
      freezeDate: null,
      nextAvailable: null,
    });
  });

  it("fails closed with 500 when querying users.timezone fails", async () => {
    dbState.userQueryError = { message: "connection timeout" };
    setupSupabaseMock(dbState);

    for (const [method, handler] of [
      ["GET", GET],
      ["POST", POST],
      ["DELETE", DELETE],
    ] as const) {
      const res = await handler(
        makeRequest(method, "?timezone=America/Los_Angeles")
      );
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to resolve timezone",
      });
    }
  });

  it("returns 500 on GET without caching when the pending freeze query fails", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    dbState.freezes = [
      { id: "freeze-1", user_id: "user-1", freeze_date: "2026-12-04" },
    ];
    dbState.pendingQueryError = { message: "pending query failed" };
    setupSupabaseMock(dbState);

    const failedRes = await GET(makeRequest("GET"));
    expect(failedRes.status).toBe(500);
    expect(await failedRes.json()).toEqual({
      error: "Failed to fetch freeze status",
    });

    // Next healthy request must hit Supabase and return the real status instead
    // of a cached false freeze status.
    dbState.pendingQueryError = null;
    const healthyRes = await GET(makeRequest("GET"));
    expect(healthyRes.status).toBe(200);
    expect(await healthyRes.json()).toEqual({
      hasFreeze: true,
      freezeDate: "2026-12-04",
      nextAvailable: "2026-12-11",
    });
  });

  it("returns 500 on GET without caching when the recent freeze query fails", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    dbState.freezes = [
      { id: "freeze-1", user_id: "user-1", freeze_date: "2026-12-02" },
    ];
    dbState.recentQueryError = { message: "recent query failed" };
    setupSupabaseMock(dbState);

    const failedRes = await GET(makeRequest("GET"));
    expect(failedRes.status).toBe(500);
    expect(await failedRes.json()).toEqual({
      error: "Failed to fetch freeze status",
    });

    dbState.recentQueryError = null;
    const healthyRes = await GET(makeRequest("GET"));
    expect(healthyRes.status).toBe(200);
    expect(await healthyRes.json()).toEqual({
      hasFreeze: false,
      freezeDate: null,
      nextAvailable: "2026-12-09",
    });
  });

  it("returns 500 on POST and does not upsert when the existing freeze lookup fails", async () => {
    dbState.existingQueryError = { message: "existing lookup failed" };
    const captured = setupSupabaseMock(dbState);

    const res = await POST(makeRequest("POST"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to apply freeze." });
    expect(captured.upsertRows).toEqual([]);
  });

  it("returns 500 on POST and does not upsert when the pending freeze count query fails", async () => {
    dbState.countQueryError = { message: "count query failed" };
    const captured = setupSupabaseMock(dbState);

    const res = await POST(makeRequest("POST"));
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to apply freeze." });
    expect(captured.upsertRows).toEqual([]);
  });
});
