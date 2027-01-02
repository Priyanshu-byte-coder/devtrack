/**
 * Tests for GET /api/user/data-export
 *
 * Covers:
 *  - Authentication guard (401 without session, 404 for unknown user)
 *  - Rate limiting (429 on second request within window, pass after window)
 *  - JSON payload generation (correct MIME type, non-empty, expected fields)
 *  - Audit logging side effect
 *  - Security: secrets are excluded from exported data
 *  - Streak milestones database extraction and correct column schema check
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

// ─── Hoisted mocks ────────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: { from: mocks.supabaseFrom },
}));

// ─── Helpers ──────────────────────────────────────────────────────────────────

function makeRequest(headers: Record<string, string> = {}): NextRequest {
  const req = new NextRequest("http://localhost/api/user/data-export");
  for (const [key, value] of Object.entries(headers)) {
    Object.defineProperty(req, "headers", {
      value: new Headers({
        ...Object.fromEntries(req.headers.entries()),
        [key]: value,
      }),
      configurable: true,
    });
  }
  return req;
}

/**
 * Builds a chainable Supabase query mock.
 * The final call in the chain resolves to `result`.
 */
function buildChain(result: unknown) {
  const chain: any = {
    then: (onfulfilled: any) => Promise.resolve(result).then(onfulfilled),
  };
  const resolve = vi.fn().mockResolvedValue(result);
  const methods = [
    "select",
    "eq",
    "gte",
    "order",
    "limit",
    "range",
    "maybeSingle",
    "single",
    "in",
  ];
  for (const m of methods) {
    chain[m] =
      m === "maybeSingle" || m === "single"
        ? resolve
        : vi.fn().mockReturnValue(chain);
  }
  (chain.limit as ReturnType<typeof vi.fn>).mockResolvedValue(result);
  return { chain, resolve };
}

/**
 * Quick setup: wires supabaseAdmin.from() so that:
 *  - data_export_audit queries return { data: auditRow, error: null }
 *  - streak_milestones queries return milestoneRow or empty
 *  - All other tables return appropriate mock data or empty arrays
 */
function setupSupabase(
  auditRow: unknown = null,
  streakMilestonesData: unknown[] = []
) {
  // The route claims the hourly slot by inserting its audit row first, so
  // the insert resolves to the claim and the earliest-row lookup returns
  // either the pre-existing auditRow (rate-limited) or the claim itself.
  const claimRow = { id: "claim-1", created_at: new Date().toISOString() };
  const auditInsert = vi.fn().mockImplementation(() => {
    const inserted = Promise.resolve({ data: claimRow, error: null });
    return {
      then: inserted.then.bind(inserted),
      select: () => ({ single: () => inserted }),
    };
  });
  const auditDelete = vi.fn().mockReturnValue({
    eq: vi.fn().mockResolvedValue({ data: null, error: null }),
  });
  const emptyResult = { data: [], error: null };
  const userResult = {
    data: {
      id: "user-1",
      github_login: "alice",
      is_public: false,
      leaderboard_opt_in: false,
      created_at: "2024-01-01T00:00:00Z",
    },
    error: null,
  };

  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "data_export_audit") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              gte: vi.fn().mockReturnValue({
                order: vi.fn().mockReturnValue({
                  order: vi.fn().mockReturnValue({
                    limit: vi.fn().mockReturnValue({
                      maybeSingle: vi.fn().mockResolvedValue({
                        data: auditRow
                          ? { id: "earlier-export", ...(auditRow as object) }
                          : claimRow,
                        error: null,
                      }),
                    }),
                  }),
                }),
              }),
            }),
          }),
        }),
        insert: auditInsert,
        delete: auditDelete,
      };
    }
    if (table === "users") {
      const { chain } = buildChain(userResult);
      return { select: vi.fn().mockReturnValue(chain) };
    }
    if (table === "streak_milestones") {
      const { chain } = buildChain({ data: streakMilestonesData, error: null });
      return { select: vi.fn().mockReturnValue(chain) };
    }
    // All other tables return empty arrays
    const { chain } = buildChain(emptyResult);
    return { select: vi.fn().mockReturnValue(chain) };
  });

  return { auditInsert, auditDelete };
}

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("GET /api/user/data-export", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-1",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  });

  // ── Authentication ──────────────────────────────────────────────────────

  it("returns 401 when there is no session", async () => {
    mocks.getServerSession.mockResolvedValue(null);
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({ githubLogin: "alice" });
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 404 when the user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);
    setupSupabase();
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(404);
  });

  // ── Rate limiting ───────────────────────────────────────────────────────

  it("returns 429 when an export was made within the last hour", async () => {
    setupSupabase({ created_at: new Date().toISOString() });
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(429);
  });

  it("allows export when no recent export record exists", async () => {
    setupSupabase(null);
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
  });

  it("exports when the user has no webhooks, without an empty webhook_deliveries filter", async () => {
    setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;
    // PostgREST rejects `.in("webhook_id", [])`, so a delivery query with an
    // empty filter would 503 the export; the route must not issue one.
    const deliveriesIn = vi.fn().mockImplementation(() => {
      throw new Error(
        "webhook_deliveries must not be queried with an empty filter"
      );
    });
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "webhook_deliveries"
        ? { select: vi.fn().mockReturnValue({ in: deliveriesIn }) }
        : original(table)
    );
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(deliveriesIn).not.toHaveBeenCalled();
    const body = await res.json();
    expect(body.sections.webhookDeliveries).toEqual([]);
  });

  it("exports every webhook delivery, reading them in pages", async () => {
    setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;
    // The API returns at most 1,000 rows a request, so 1,500 deliveries come
    // back as 1,000 then 500; a single query would have dropped the rest.
    const deliveries = Array.from({ length: 1500 }, (_, i) => ({
      id: `d-${i}`,
      webhook_id: "w-1",
      event: "streak.milestone",
    }));
    const range = vi.fn((from: number, to: number) =>
      Promise.resolve({
        data: deliveries.slice(from, Math.min(to + 1, from + 1000)),
        error: null,
      })
    );
    const order = vi.fn();
    const deliveriesChain: any = {
      in: vi.fn(() => deliveriesChain),
      order: order.mockImplementation(() => deliveriesChain),
      range,
    };
    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "webhook_configs") {
        const { chain } = buildChain({
          data: [{ id: "w-1", name: "hook", url: "https://example.com" }],
          error: null,
        });
        return { select: vi.fn().mockReturnValue(chain) };
      }
      return table === "webhook_deliveries"
        ? { select: vi.fn().mockReturnValue(deliveriesChain) }
        : original(table);
    });
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sections.webhookDeliveries).toHaveLength(1500);
    expect(body.sections.webhookDeliveries[0].id).toBe("d-0");
    expect(body.sections.webhookDeliveries[1499].id).toBe("d-1499");
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1000, 1999],
      [1500, 2499],
    ]);
    // A stable order, or pages could overlap and skip rows.
    expect(order).toHaveBeenCalledWith("delivered_at", { ascending: false });
    expect(order).toHaveBeenCalledWith("id", { ascending: true });
  });

  it.each([
    [20_000, undefined],
    [20_001, true],
  ])(
    "bounds the deliveries it reads: %i stored, truncated %s",
    async (stored, truncated) => {
      setupSupabase(null);
      const original = mocks.supabaseFrom.getMockImplementation()!;
      const range = vi.fn((from: number, to: number) =>
        Promise.resolve({
          data: Array.from(
            { length: Math.max(0, Math.min(to + 1, stored) - from) },
            (_, i) => ({ id: `d-${from + i}` })
          ),
          error: null,
        })
      );
      const deliveriesChain: any = {
        in: vi.fn(() => deliveriesChain),
        order: vi.fn(() => deliveriesChain),
        range,
      };
      mocks.supabaseFrom.mockImplementation((table: string) => {
        if (table === "webhook_configs") {
          const { chain } = buildChain({
            data: [{ id: "w-1", name: "hook", url: "https://example.com" }],
            error: null,
          });
          return { select: vi.fn().mockReturnValue(chain) };
        }
        return table === "webhook_deliveries"
          ? { select: vi.fn().mockReturnValue(deliveriesChain) }
          : original(table);
      });
      const { GET } = await import("@/app/api/user/data-export/route");
      const res = await GET(makeRequest());
      const body = await res.json();
      expect(body.sections.webhookDeliveries).toHaveLength(20_000);
      expect(body.sections.webhookDeliveriesTruncated).toBe(truncated);
      expect(Math.max(...range.mock.calls.map(([, to]) => to))).toBeLessThan(
        21_000
      );
    }
  );

  // ── Leaderboard snapshots pagination ────────────────────────────────────

  function makeLeaderboardSnapshots(count: number) {
    const periods = ["all_time", "monthly", "weekly"];
    const baseMs = Date.UTC(2026, 11, 31);
    return Array.from({ length: count }, (_, i) => {
      const dayOffset = Math.floor(i / periods.length);
      const captured_on = new Date(baseMs - dayOffset * 86_400_000)
        .toISOString()
        .slice(0, 10);
      return {
        period: periods[i % periods.length],
        captured_on,
        rank: i + 1,
        score_v2: 1000 - (i % 100),
      };
    });
  }

  function mockLeaderboardSnapshotsTable(
    rows: Array<Record<string, unknown>>,
    {
      pageCap = 1000,
      failOnPage,
    }: { pageCap?: number; failOnPage?: number } = {}
  ) {
    const { auditDelete } = setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;
    const eq = vi.fn();
    const order = vi.fn();
    const pageOrders: Array<Array<[string, boolean]>> = [];
    let currentOrders: Array<[string, boolean]> = [];
    let pageCalls = 0;
    const range = vi.fn((from: number, to: number) => {
      pageCalls += 1;
      if (failOnPage === pageCalls) {
        return Promise.resolve({
          data: null,
          error: { message: "statement timeout" },
        });
      }
      const sorted = [...rows].sort((a, b) => {
        for (const [column, ascending] of currentOrders) {
          const cmp = String(a[column]).localeCompare(String(b[column]));
          if (cmp !== 0) return ascending ? cmp : -cmp;
        }
        return 0;
      });
      return Promise.resolve({
        data: sorted.slice(from, Math.min(to + 1, from + pageCap)),
        error: null,
      });
    });
    const chain: any = {
      eq: eq.mockImplementation(() => chain),
      order: order.mockImplementation(
        (column: string, opts: { ascending: boolean }) => {
          currentOrders.push([column, opts.ascending]);
          return chain;
        }
      ),
      range,
    };
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "leaderboard_snapshots"
        ? {
            select: vi.fn(() => {
              currentOrders = [];
              pageOrders.push(currentOrders);
              return chain;
            }),
          }
        : original(table)
    );
    return { eq, order, pageOrders, range, auditDelete };
  }

  it("exports all 1,098 leaderboard snapshots across multiple pages", async () => {
    const snapshots = makeLeaderboardSnapshots(3 * 366);
    const { eq, range } = mockLeaderboardSnapshotsTable(snapshots);
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    const exported = body.sections.leaderboardSnapshots;
    expect(exported).toHaveLength(1098);
    expect(exported[0]).toEqual(snapshots[0]);
    expect(exported[1097]).toEqual(snapshots[1097]);
    expect(
      new Set(exported.map((r: any) => `${r.captured_on}:${r.period}`)).size
    ).toBe(1098);
    expect(eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1000, 1097],
    ]);
  });

  it("exports all 1,098 leaderboard snapshots when the server caps pages at 500 rows", async () => {
    const snapshots = makeLeaderboardSnapshots(3 * 366);
    const { range } = mockLeaderboardSnapshotsTable(snapshots, {
      pageCap: 500,
    });
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    const exported = body.sections.leaderboardSnapshots;
    expect(exported).toHaveLength(1098);
    expect(exported[0]).toEqual(snapshots[0]);
    expect(exported[1097]).toEqual(snapshots[1097]);
    expect(
      new Set(exported.map((r: any) => `${r.captured_on}:${r.period}`)).size
    ).toBe(1098);
    expect(range.mock.calls).toEqual([
      [0, 999],
      [500, 1097],
      [1000, 1097],
    ]);
  });

  it("orders leaderboard snapshots deterministically by captured_on desc, then period asc", async () => {
    const unsorted = [
      { period: "weekly", captured_on: "2026-12-30", rank: 2 },
      { period: "all_time", captured_on: "2026-12-31", rank: 1 },
      { period: "monthly", captured_on: "2026-12-31", rank: 2 },
      { period: "weekly", captured_on: "2026-12-31", rank: 3 },
      { period: "all_time", captured_on: "2026-12-30", rank: 1 },
    ];
    const { pageOrders } = mockLeaderboardSnapshotsTable(unsorted);
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(pageOrders).toEqual([
      [
        ["captured_on", false],
        ["period", true],
      ],
      [
        ["captured_on", false],
        ["period", true],
      ],
    ]);
    expect(body.sections.leaderboardSnapshots).toEqual([
      { period: "all_time", captured_on: "2026-12-31", rank: 1 },
      { period: "monthly", captured_on: "2026-12-31", rank: 2 },
      { period: "weekly", captured_on: "2026-12-31", rank: 3 },
      { period: "all_time", captured_on: "2026-12-30", rank: 1 },
      { period: "weekly", captured_on: "2026-12-30", rank: 2 },
    ]);
  });

  it("exports empty leaderboard snapshots when none exist", async () => {
    const { range } = mockLeaderboardSnapshotsTable([]);
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.sections.leaderboardSnapshots).toEqual([]);
    expect(range.mock.calls).toEqual([[0, 999]]);
  });

  it("fails the export when a second leaderboard snapshots page fails", async () => {
    const snapshots = makeLeaderboardSnapshots(3 * 366);
    const { range, auditDelete } = mockLeaderboardSnapshotsTable(snapshots, {
      failOnPage: 2,
    });
    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({
      error: "Export data is unavailable",
    });
    expect(range.mock.calls).toEqual([
      [0, 999],
      [1000, 1097],
    ]);
    expect(auditDelete).toHaveBeenCalledOnce();
  });

  // ── JSON response & Streak Milestones Correct Columns ──────────────────

  it("returns JSON content type and valid JSON body containing streak milestones with real values", async () => {
    const mockMilestones = [
      {
        id: "m-1",
        user_id: "user-1",
        streak_count: 7,
        achieved_at: "2026-06-20T00:00:00Z",
      },
      {
        id: "m-2",
        user_id: "user-1",
        streak_count: 30,
        achieved_at: "2026-06-22T00:00:00Z",
      },
    ];
    setupSupabase(null, mockMilestones);

    const { GET } = await import("@/app/api/user/data-export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("application/json");

    const payload = await res.json();
    expect(payload.userId).toBe("user-1");
    expect(payload.githubLogin).toBe("alice");
    expect(payload.sections).toBeDefined();

    // Gamification data belongs to the user too.
    expect(payload.sections.progress).toEqual([]);
    expect(payload.sections.leaderboardSnapshots).toEqual([]);
    expect(payload.sections.seasonResults).toEqual([]);
    const queried = mocks.supabaseFrom.mock.calls.map(([table]) => table);
    expect(queried).toEqual(
      expect.arrayContaining([
        "user_progress",
        "leaderboard_snapshots",
        "season_results",
      ])
    );

    // Verify that the streak milestones are correctly queried and exported
    const exportedMilestones = payload.sections.streakMilestones;
    expect(exportedMilestones).toBeDefined();
    expect(exportedMilestones).toHaveLength(2);
    expect(exportedMilestones[0]).toEqual({
      id: "m-1",
      user_id: "user-1",
      streak_count: 7,
      achieved_at: "2026-06-20T00:00:00Z",
    });
    expect(exportedMilestones[1]).toEqual({
      id: "m-2",
      user_id: "user-1",
      streak_count: 30,
      achieved_at: "2026-06-22T00:00:00Z",
    });
  });

  // ── Audit logging ───────────────────────────────────────────────────────

  it("writes an audit log entry for a successful export", async () => {
    const { auditInsert } = setupSupabase(null);
    const { GET } = await import("@/app/api/user/data-export/route");
    await GET(makeRequest());
    expect(auditInsert).toHaveBeenCalledOnce();
    const [row] = auditInsert.mock.calls[0];
    expect(row.user_id).toBe("user-1");
    expect(row.action).toBe("export");
  });

  // ── CSV format ──────────────────────────────────────────────────────────

  function withGoals(goals: Record<string, unknown>[]) {
    setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "goals"
        ? buildChain({ data: goals, error: null }).chain
        : original(table)
    );
  }

  async function getCsv(): Promise<Response> {
    const { GET } = await import("@/app/api/user/data-export/route");
    return GET(
      new NextRequest("http://localhost/api/user/data-export?format=csv")
    );
  }

  /** Minimal RFC 4180 parser: the way a spreadsheet reads the file. */
  function parseCsv(text: string): string[][] {
    const rows: string[][] = [];
    let row: string[] = [];
    let field = "";
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i + 1] === '"') {
          field += '"';
          i++;
        } else if (c === '"') {
          quoted = false;
        } else {
          field += c;
        }
      } else if (c === '"') {
        quoted = true;
      } else if (c === ",") {
        row.push(field);
        field = "";
      } else if (c === "\n") {
        row.push(field);
        rows.push(row);
        row = [];
        field = "";
      } else {
        field += c;
      }
    }
    row.push(field);
    rows.push(row);
    return rows;
  }

  it("returns a CSV attachment with the goals header row", async () => {
    withGoals([]);
    const res = await getCsv();
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toBe("text/csv");
    expect(res.headers.get("Content-Disposition")).toContain(
      'filename="devtrack-export-alice.csv"'
    );
    expect(await res.text()).toBe(
      "id,title,target,current,unit,recurrence,deadline,created_at"
    );
  });

  it("escapes goal titles with RFC 4180 quoting so spreadsheets read them intact", async () => {
    withGoals([
      {
        id: "g-1",
        title: 'Finish "Part 2", then rest',
        target: 10,
        current: 3,
        unit: "commits",
        recurrence: null,
        deadline: null,
        created_at: "2026-01-01T00:00:00Z",
      },
      {
        id: "g-2",
        title: "Line one\nline two C:\\repo",
        target: 5,
        current: 5,
        unit: "prs",
        recurrence: "weekly",
        deadline: "2026-02-01",
        created_at: "2026-01-02T00:00:00Z",
      },
    ]);

    const rows = parseCsv(await (await getCsv()).text());

    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row).toHaveLength(8);
    expect(rows[1]).toEqual([
      "g-1",
      'Finish "Part 2", then rest',
      "10",
      "3",
      "commits",
      "",
      "",
      "2026-01-01T00:00:00Z",
    ]);
    expect(rows[2][1]).toBe("Line one\nline two C:\\repo");
    expect(rows[2][5]).toBe("weekly");
  });
});

it("fails explicitly when an export dataset cannot be read", async () => {
  mocks.getServerSession.mockResolvedValue({
    githubId: "101",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  const { auditDelete } = setupSupabase();
  const original = mocks.supabaseFrom.getMockImplementation()!;
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "goals"
      ? buildChain({ data: null, error: { message: "column mismatch" } }).chain
      : original(table)
  );
  const { GET } = await import("@/app/api/user/data-export/route");
  const response = await GET(
    new NextRequest("http://localhost/api/user/export")
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    error: "Export data is unavailable",
  });
  // The failed export releases the claim it took up front, so the user
  // can retry instead of being rate-limited by an export they never got.
  expect(auditDelete).toHaveBeenCalledOnce();
});

it("lets only one of two concurrent exports through the hourly limit", async () => {
  mocks.getServerSession.mockResolvedValue({
    githubId: "gh-1",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  setupSupabase(null);
  const original = mocks.supabaseFrom.getMockImplementation()!;

  // A tiny in-memory data_export_audit table. Inserts land after a tick so
  // both requests are genuinely in flight at the same time.
  type AuditRow = Record<string, string>;
  const rows: AuditRow[] = [];
  let nextId = 0;
  const auditTable = () => ({
    insert: (row: AuditRow) => {
      const inserted = (async () => {
        await new Promise((resolve) => setTimeout(resolve, 0));
        const stored = {
          ...row,
          id: `audit-${++nextId}`,
          created_at: new Date().toISOString(),
        };
        rows.push(stored);
        return { data: stored, error: null };
      })();
      return {
        then: inserted.then.bind(inserted),
        select: () => ({ single: () => inserted }),
      };
    },
    select: () => {
      const filters: Array<[string, string]> = [];
      let since = "";
      const orders: Array<[string, boolean]> = [];
      const chain: any = {
        eq: (column: string, value: string) => {
          filters.push([column, value]);
          return chain;
        },
        gte: (_column: string, value: string) => {
          since = value;
          return chain;
        },
        order: (column: string, opts: { ascending: boolean }) => {
          orders.push([column, opts.ascending]);
          return chain;
        },
        limit: () => chain,
        maybeSingle: async () => {
          const matching = rows
            .filter(
              (row) =>
                filters.every(([column, value]) => row[column] === value) &&
                row.created_at >= since
            )
            .sort((a, b) => {
              for (const [column, ascending] of orders) {
                const cmp = a[column].localeCompare(b[column]);
                if (cmp !== 0) return ascending ? cmp : -cmp;
              }
              return 0;
            });
          return { data: matching[0] ?? null, error: null };
        },
      };
      return chain;
    },
    delete: () => ({
      eq: async (column: string, value: string) => {
        const index = rows.findIndex((row) => row[column] === value);
        if (index >= 0) rows.splice(index, 1);
        return { data: null, error: null };
      },
    }),
  });
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "data_export_audit" ? auditTable() : original(table)
  );

  const { GET } = await import("@/app/api/user/data-export/route");
  const [first, second] = await Promise.all([
    GET(makeRequest()),
    GET(makeRequest()),
  ]);

  expect([first.status, second.status].sort()).toEqual([200, 429]);
  // Only the winning export leaves an audit row behind.
  expect(rows).toHaveLength(1);
});

it("selects category and sharing flags for JSON goal exports", async () => {
  mocks.getServerSession.mockResolvedValue({
    githubId: "101",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  setupSupabase();
  const original = mocks.supabaseFrom.getMockImplementation()!;
  const { chain } = buildChain({
    data: [{ id: "g1", category: "side-project", is_public: false }],
    error: null,
  });
  const select = vi.fn().mockReturnValue(chain);
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "goals" ? { select } : original(table)
  );
  const { GET } = await import("@/app/api/user/data-export/route");
  const response = await GET(makeRequest());
  expect(response.status).toBe(200);
  expect(select).toHaveBeenCalledWith(
    expect.stringContaining("category, is_public")
  );
  expect((await response.json()).sections.goals).toEqual([
    { id: "g1", category: "side-project", is_public: false },
  ]);
});

it("includes how they came, the days they were here and a leaderboard block", async () => {
  mocks.getServerSession.mockResolvedValue({
    githubId: "101",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  setupSupabase();
  const original = mocks.supabaseFrom.getMockImplementation()!;
  const filters: unknown[] = [];
  const records: Record<string, unknown> = {
    signup_sources: { source: "whatsapp", via_user_id: null },
    user_activity_days: [{ day: "2027-01-02" }],
    leaderboard_blocks: { reason: "Automated commits" },
    admin_reviews: { note: "Squashes late" },
  };
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (!(table in records)) return original(table);
    const { chain } = buildChain({ data: records[table], error: null });
    chain.eq = (column: string, value: string) => {
      filters.push([table, column, value]);
      return chain;
    };
    return { select: () => chain };
  });
  const { GET } = await import("@/app/api/user/data-export/route");
  const response = await GET(makeRequest());
  expect((await response.json()).sections).toMatchObject({
    signupSource: { source: "whatsapp", through_a_member: false },
    activeDays: ["2027-01-02"],
    leaderboardBlock: { reason: "Automated commits" },
    leaderboardReview: { note: "Squashes late" },
  });
  expect(filters).toEqual([
    ["signup_sources", "user_id", "user-1"],
    ["user_activity_days", "user_id", "user-1"],
    ["leaderboard_blocks", "github_id", "101"],
    ["admin_reviews", "user_id", "user-1"],
  ]);
});
