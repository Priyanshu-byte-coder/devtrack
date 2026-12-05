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
  upsertError?: { message: string } | null;
  deleteError?: { message: string } | null;
  freezeQueries: number;
};

function setupSupabaseMock(state: DbState) {
  const captured = {
    gteDates: [] as string[],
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
      return {
        select: vi.fn(
          (_cols?: string, opts?: { count?: string; head?: boolean }) => ({
            eq: vi.fn((_col: string, userId: string) => ({
              gte: vi.fn((_dateCol: string, minDate: string) => {
                captured.gteDates.push(minDate);
                if (opts?.head) {
                  const matching = state.freezes.filter(
                    (f) => f.user_id === userId && f.freeze_date >= minDate
                  );
                  return Promise.resolve({
                    count: matching.length,
                    error: null,
                  });
                }
                return {
                  limit: vi.fn().mockImplementation(async () => {
                    state.freezeQueries += 1;
                    const matching = state.freezes.filter(
                      (f) => f.user_id === userId && f.freeze_date >= minDate
                    );
                    return { data: matching.slice(0, 1), error: null };
                  }),
                };
              }),
              eq: vi.fn((_dateCol: string, freezeDate: string) => ({
                maybeSingle: vi.fn().mockImplementation(async () => {
                  const match =
                    state.freezes.find(
                      (f) =>
                        f.user_id === userId && f.freeze_date === freezeDate
                    ) ?? null;
                  return { data: match ? { id: match.id } : null, error: null };
                }),
              })),
            })),
          })
        ),
        upsert: vi.fn((row: { user_id: string; freeze_date: string }) => {
          captured.upsertRows.push(row);
          const created = {
            id: `freeze-${state.freezes.length + 1}`,
            ...row,
          };
          return {
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockImplementation(async () => {
                if (state.upsertError) {
                  return { data: null, error: state.upsertError };
                }
                const idx = state.freezes.findIndex(
                  (f) =>
                    f.user_id === row.user_id &&
                    f.freeze_date === row.freeze_date
                );
                if (idx === -1) state.freezes.push(created);
                return { data: created, error: null };
              }),
            }),
          };
        }),
        delete: vi.fn(() => ({
          eq: vi.fn((_col: string, userId: string) => ({
            eq: vi.fn((_dateCol: string, freezeDate: string) => {
              captured.deleteDates.push(freezeDate);
              if (state.deleteError) {
                return Promise.resolve({ error: state.deleteError });
              }
              state.freezes = state.freezes.filter(
                (f) => !(f.user_id === userId && f.freeze_date === freezeDate)
              );
              return Promise.resolve({ error: null });
            }),
          })),
        })),
      };
    }

    throw new Error(`Unexpected table: ${table}`);
  });

  return captured;
}

describe("/api/streak/freeze", () => {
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

  it("returns 401 when unauthenticated across GET, POST, and DELETE", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    expect((await GET(makeRequest("GET"))).status).toBe(401);
    expect((await POST(makeRequest("POST"))).status).toBe(401);
    expect((await DELETE(makeRequest("DELETE"))).status).toBe(401);
  });

  it("returns 404 when the app user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);

    expect((await GET(makeRequest("GET"))).status).toBe(404);
    expect((await POST(makeRequest("POST"))).status).toBe(404);
    expect((await DELETE(makeRequest("DELETE"))).status).toBe(404);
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

  it("uses browser timezone fallback when saved timezone is UTC", async () => {
    vi.useFakeTimers();
    // 2026-12-04T05:00:00Z is 2026-12-03T21:00:00-08:00 in America/Los_Angeles
    vi.setSystemTime(new Date("2026-12-04T05:00:00.000Z"));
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
    });

    const delRes = await DELETE(
      makeRequest("DELETE", "?timezone=America/Los_Angeles")
    );
    expect(delRes.status).toBe(200);
    expect(captured.deleteDates).toEqual(["2026-12-03"]);
  });

  it("keeps saved non-UTC account timezone authoritative over browser timezone", async () => {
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
  });

  it("invalidates cached GET status immediately after POST and DELETE", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    setupSupabaseMock(dbState);

    // 1. Initial GET populates cache with hasFreeze: false
    const initial = await GET(makeRequest("GET", "?timezone=America/New_York"));
    expect(await initial.json()).toEqual({
      hasFreeze: false,
      freezeDate: null,
    });
    expect(dbState.freezeQueries).toBe(1);

    // 2. Second GET hits cache (no extra DB query)
    const cached = await GET(makeRequest("GET", "?timezone=America/New_York"));
    expect(await cached.json()).toEqual({ hasFreeze: false, freezeDate: null });
    expect(dbState.freezeQueries).toBe(1);

    // 3. POST creates freeze and evicts cache
    const applied = await POST(
      makeRequest("POST", "?timezone=America/New_York")
    );
    expect(applied.status).toBe(201);

    // 4. Immediate GET sees hasFreeze: true
    const afterPost = await GET(
      makeRequest("GET", "?timezone=America/New_York")
    );
    expect(await afterPost.json()).toEqual({
      hasFreeze: true,
      freezeDate: "2026-12-04",
    });
    expect(dbState.freezeQueries).toBe(2);

    // 5. DELETE removes freeze and evicts cache
    const cancelled = await DELETE(
      makeRequest("DELETE", "?timezone=America/New_York")
    );
    expect(cancelled.status).toBe(200);

    // 6. Immediate GET sees hasFreeze: false again
    const afterDelete = await GET(
      makeRequest("GET", "?timezone=America/New_York")
    );
    expect(await afterDelete.json()).toEqual({
      hasFreeze: false,
      freezeDate: null,
    });
    expect(dbState.freezeQueries).toBe(3);
  });

  it("also invalidates UTC fallback cache key when browser timezone is used", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    setupSupabaseMock(dbState);

    // Caller A (e.g. legacy caller without ?timezone) populates UTC cache
    const utcInitial = await GET(makeRequest("GET"));
    expect(await utcInitial.json()).toEqual({
      hasFreeze: false,
      freezeDate: null,
    });

    // Caller B applies freeze with browser timezone
    const applied = await POST(
      makeRequest("POST", "?timezone=America/New_York")
    );
    expect(applied.status).toBe(201);

    // Caller A immediately sees the freeze instead of stale UTC cache
    const utcAfterPost = await GET(makeRequest("GET"));
    expect(await utcAfterPost.json()).toEqual({
      hasFreeze: true,
      freezeDate: "2026-12-04",
    });

    // Caller B cancels freeze with browser timezone
    const deleted = await DELETE(
      makeRequest("DELETE", "?timezone=America/New_York")
    );
    expect(deleted.status).toBe(200);

    // Caller A immediately sees the freeze cleared instead of stale UTC cache
    const utcAfterDelete = await GET(makeRequest("GET"));
    expect(await utcAfterDelete.json()).toEqual({
      hasFreeze: false,
      freezeDate: null,
    });
  });

  it("uses browser timezone when saved timezone is null and keeps saved non-UTC authoritative even with invalid query timezone", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T05:00:00.000Z"));
    dbState.userTimezone = null;
    const captured = setupSupabaseMock(dbState);

    const nullTzPost = await POST(
      makeRequest("POST", "?timezone=America/Los_Angeles")
    );
    expect(nullTzPost.status).toBe(201);
    expect(captured.upsertRows).toEqual([
      { user_id: "user-1", freeze_date: "2026-12-03" },
    ]);

    dbState.userTimezone = "Asia/Tokyo";
    const getRes = await GET(makeRequest("GET", "?timezone=Invalid/Zone"));
    expect(getRes.status).toBe(200);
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

  it("returns 409 when user already has a pending freeze", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    dbState.freezes.push({
      id: "freeze-1",
      user_id: "user-1",
      freeze_date: "2026-12-04",
    });
    setupSupabaseMock(dbState);

    const res = await POST(makeRequest("POST"));
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: "You already have a pending freeze.",
    });
  });

  it("returns 500 on database write failures in POST and DELETE", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-04T12:00:00.000Z"));
    dbState.upsertError = { message: "db error" };
    dbState.deleteError = { message: "db error" };
    setupSupabaseMock(dbState);

    const postRes = await POST(makeRequest("POST"));
    expect(postRes.status).toBe(500);

    const delRes = await DELETE(makeRequest("DELETE"));
    expect(delRes.status).toBe(500);
  });
});
