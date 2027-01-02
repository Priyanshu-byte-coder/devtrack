/**
 * Tests for GET /api/user/export
 *
 * Covers:
 *  - Authentication guard (401 without session, 404 for unknown user)
 *  - Rate limiting (429 on second request within window, pass after window)
 *  - ZIP archive generation (correct MIME type, non-empty buffer)
 *  - Audit logging side effect
 *  - Security: secrets are excluded from exported data
 *  - User isolation: data is scoped to the requesting user
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { strFromU8, unzipSync } from "fflate";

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
  const req = new NextRequest("http://localhost/api/user/export");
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
 * The final call in the chain (`maybeSingle` or `limit`) resolves to `result`.
 */
function buildChain(result: unknown) {
  const chain: any = {
    then: (onfulfilled: any) => Promise.resolve(result).then(onfulfilled),
  };
  const resolve = vi.fn().mockResolvedValue(result);
  const methods = [
    "select",
    "eq",
    "gt",
    "gte",
    "order",
    "limit",
    "maybeSingle",
    "single",
  ];
  for (const m of methods) {
    chain[m] =
      m === "maybeSingle" || m === "single"
        ? resolve
        : vi.fn().mockReturnValue(chain);
  }
  // make limit resolve too (some queries don't call maybeSingle)
  (chain.limit as ReturnType<typeof vi.fn>).mockResolvedValue(result);
  return { chain, resolve };
}

/**
 * Quick setup: wires supabaseAdmin.from() so that:
 *  - data_export_audit queries return { data: auditRow, error: null }
 *  - All other tables return { data: [], error: null }
 *
 * `auditRow` null means "no recent export" → rate limit not hit.
 */
function setupSupabase(auditRow: unknown = null) {
  const claimRow = {
    id: "claim-1",
    created_at: new Date().toISOString(),
  };
  const auditSingle = vi
    .fn()
    .mockResolvedValue({ data: claimRow, error: null });
  const auditInsert = vi.fn().mockReturnValue({
    select: vi.fn().mockReturnValue({ single: auditSingle }),
  });
  const auditDeleteEq = vi.fn().mockResolvedValue({ data: null, error: null });
  const auditDelete = vi.fn().mockReturnValue({ eq: auditDeleteEq });
  const emptyResult = { data: [], error: null };
  const singleResult = {
    data: {
      id: "user-1",
      github_login: "alice",
      bio: "",
      is_public: false,
      leaderboard_opt_in: false,
      weekly_digest_opt_in: false,
      public_widgets: ["streak", "prs"],
      timezone: "UTC",
      created_at: "2024-01-01T00:00:00Z",
    },
    error: null,
  };
  const streakMilestonesSelect = vi
    .fn()
    .mockReturnValue(buildChain(emptyResult).chain);
  const userSelect = vi.fn((columns: string) => {
    const selectedColumns = columns.split(",").map((column) => column.trim());
    const selectedUser = Object.fromEntries(
      selectedColumns
        .filter((column) => column in singleResult.data)
        .map((column) => [
          column,
          singleResult.data[column as keyof typeof singleResult.data],
        ])
    );
    return buildChain({ data: selectedUser, error: null }).chain;
  });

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
                      maybeSingle: vi
                        .fn()
                        .mockResolvedValue({ data: auditRow, error: null }),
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
      return { select: userSelect };
    }
    if (table === "streak_milestones") {
      return { select: streakMilestonesSelect };
    }
    // All other tables return empty arrays
    const { chain } = buildChain(emptyResult);
    return { select: vi.fn().mockReturnValue(chain) };
  });

  return {
    auditInsert,
    auditDelete,
    auditDeleteEq,
    streakMilestonesSelect,
    userSelect,
  };
}

type HistoryRow = { id: string; user_id: string };

function mockHistoryTables(
  goals: HistoryRow[],
  snapshots: HistoryRow[],
  options: { failSnapshotAfter?: string; responseLimit?: number } = {}
) {
  const from = mocks.supabaseFrom.getMockImplementation()!;
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table !== "metric_snapshots" && table !== "goal_history")
      return from(table);

    let owner: string | undefined;
    let after: string | undefined;
    let requestedLimit = 1000;
    const rows = table === "goal_history" ? goals : snapshots;
    const query = {
      eq(column: string, value: string) {
        expect(column).toBe("user_id");
        owner = value;
        return query;
      },
      gt(column: string, value: string) {
        expect(column).toBe("id");
        after = value;
        return query;
      },
      order() {
        return query;
      },
      limit(size: number) {
        requestedLimit = size;
        return query;
      },
      then<T>(
        resolve: (result: { data: HistoryRow[] | null; error: unknown }) => T
      ) {
        if (
          table === "metric_snapshots" &&
          after &&
          after === options.failSnapshotAfter
        ) {
          return Promise.resolve(
            resolve({ data: null, error: { message: "read failed" } })
          );
        }
        const limit = Math.min(
          requestedLimit,
          options.responseLimit ?? requestedLimit
        );
        const data = rows
          .filter((row) => row.user_id === owner && (!after || row.id > after))
          .slice(0, limit);
        return Promise.resolve(resolve({ data, error: null }));
      },
    };
    return { select: () => query };
  });
}

type WebhookConfigRow = {
  id: string;
  user_id: string;
  name: string;
  url: string;
  events: string[];
  is_enabled: boolean;
  created_at: string;
};

type DeliveryRow = {
  id: string;
  webhook_id: string;
  event: string;
  status_code: number;
  success: boolean;
  error_message: string | null;
  delivered_at: string | null;
};

/**
 * Filter-aware webhook_configs mock. It behaves like the database: rows are
 * narrowed only when .eq("user_id", ...) is applied, and it resolves whether or
 * not .eq(...) is called. Dropping the user filter therefore returns other
 * users' webhooks and fails an assertion instead of crashing the mock chain.
 */
function mockWebhookTables(
  configs: WebhookConfigRow[],
  deliveries: DeliveryRow[]
) {
  const from = mocks.supabaseFrom.getMockImplementation()!;
  const configSelects: string[] = [];
  const configEqCalls: [string, unknown][] = [];
  const deliverySelects: string[] = [];
  const deliveryInValues: string[][] = [];

  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "webhook_configs") {
      return {
        select: (columns: string) => {
          configSelects.push(columns);
          const selected = columns.split(",").map((c) => c.trim());
          const filters: [string, unknown][] = [];
          const query = {
            eq(column: string, value: unknown) {
              configEqCalls.push([column, value]);
              filters.push([column, value]);
              return query;
            },
            then<T>(
              resolve: (result: { data: unknown[]; error: null }) => T,
              reject?: (reason: unknown) => T
            ) {
              const data = configs
                .filter((row) =>
                  filters.every(
                    ([column, value]) =>
                      (row as Record<string, unknown>)[column] === value
                  )
                )
                .map((row) =>
                  Object.fromEntries(
                    selected
                      .filter((column) => column in row)
                      .map((column) => [
                        column,
                        row[column as keyof WebhookConfigRow],
                      ])
                  )
                );
              return Promise.resolve({ data, error: null }).then(
                resolve,
                reject
              );
            },
          };
          return query;
        },
      };
    }
    if (table === "webhook_deliveries") {
      let filteredIds: string[] = [];
      let after: string | undefined;
      let requestedLimit = 1000;
      const query = {
        in(column: string, values: string[]) {
          expect(column).toBe("webhook_id");
          filteredIds = values;
          deliveryInValues.push(values);
          return query;
        },
        order() {
          return query;
        },
        limit(size: number) {
          requestedLimit = size;
          return query;
        },
        gt(column: string, value: string) {
          expect(column).toBe("id");
          after = value;
          return query;
        },
        then<T>(resolve: (result: { data: DeliveryRow[]; error: null }) => T) {
          const data = deliveries
            .filter(
              (row) =>
                filteredIds.includes(row.webhook_id) &&
                (!after || row.id > after)
            )
            .slice(0, requestedLimit);
          return Promise.resolve(resolve({ data, error: null }));
        },
      };
      return {
        select: (columns: string) => {
          deliverySelects.push(columns);
          return query;
        },
      };
    }
    return from(table);
  });

  return { configSelects, configEqCalls, deliverySelects, deliveryInValues };
}

// ─── Tests ────────────────────────────────────────────────────────────────────
describe("GET /api/user/export", () => {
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
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 401 when session has no githubId", async () => {
    mocks.getServerSession.mockResolvedValue({ githubLogin: "alice" });
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(401);
  });

  it("returns 404 when the user cannot be resolved", async () => {
    mocks.resolveAppUser.mockResolvedValue(null);
    setupSupabase();
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(404);
  });

  // ── Rate limiting ───────────────────────────────────────────────────────

  it("returns 429 when an export was made within the last hour", async () => {
    setupSupabase({ created_at: new Date().toISOString() });
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(429);
  });

  it("includes Retry-After header in 429 response", async () => {
    setupSupabase({ created_at: new Date().toISOString() });
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.headers.get("Retry-After")).toBeTruthy();
  });

  it("includes retryAfterSeconds in 429 response body", async () => {
    setupSupabase({ created_at: new Date().toISOString() });
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    const body = await res.json();
    expect(typeof body.retryAfterSeconds).toBe("number");
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("allows export when no recent export record exists", async () => {
    setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
  });

  // ── ZIP response ────────────────────────────────────────────────────────

  it("returns Content-Type application/zip", async () => {
    setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.headers.get("Content-Type")).toBe("application/zip");
  });

  it("returns a non-empty response body", async () => {
    setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    const buf = await res.arrayBuffer();
    expect(buf.byteLength).toBeGreaterThan(0);
  });

  it("includes repository scope in portable goals", async () => {
    setupSupabase();
    const original = mocks.supabaseFrom.getMockImplementation()!;
    const goal = {
      id: "g1",
      repo: "owner/repo",
      category: "side-project",
      is_public: false,
    };
    const select = vi
      .fn()
      .mockReturnValue(buildChain({ data: [goal], error: null }).chain);
    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "goals" ? { select } : original(table)
    );
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    expect(select).toHaveBeenCalledWith(expect.stringContaining("repo"));
    expect(select).toHaveBeenCalledWith(
      expect.stringContaining("category, is_public")
    );
    expect(JSON.parse(strFromU8(zip["goals.json"])).goals).toEqual([goal]);
  });
  it("includes public widget preferences in profile.json", async () => {
    const { userSelect } = setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const profile = JSON.parse(strFromU8(zip["profile.json"]));

    expect(userSelect).toHaveBeenCalledWith(
      expect.stringContaining("public_widgets")
    );
    expect(profile.account.public_widgets).toEqual(["streak", "prs"]);
  });

  it("sets Content-Disposition as attachment with .zip filename", async () => {
    setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    const cd = res.headers.get("Content-Disposition") ?? "";
    expect(cd).toContain("attachment");
    expect(cd).toContain(".zip");
  });

  it("sets Cache-Control: no-store", async () => {
    setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.headers.get("Cache-Control")).toBe("no-store");
  });

  it("exports past both old limits and uses the same scoped snapshots for both ZIP entries", async () => {
    setupSupabase();
    const rows = (n: number) =>
      Array.from({ length: n }, (_, i) => ({
        id: String(i).padStart(4, "0"),
        user_id: "user-1",
      }));
    const goals = rows(501).map((row) => ({
      ...row,
      period_end: "2026-12-01T00:00:00Z",
    }));
    const snapshots = rows(1001).map((row) => ({
      ...row,
      snapshot_at: "2026-12-01T00:00:00Z",
      commits: Number(row.id),
      prs_open: 0,
      prs_merged: 0,
      issues_closed: 0,
    }));
    mockHistoryTables(
      [{ id: "-unrelated", user_id: "user-2" }, ...goals],
      [{ id: "-unrelated", user_id: "user-2" }, ...snapshots],
      { responseLimit: 333 }
    );

    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const embeddedGoals = JSON.parse(strFromU8(zip["goals.json"])).goalHistory;
    const embeddedSnapshots = JSON.parse(
      strFromU8(zip["streaks.json"])
    ).snapshotHistory;
    const csv = strFromU8(zip["contributions.csv"]).trimEnd().split("\n");
    expect(embeddedGoals.map((row: HistoryRow) => row.id)).toEqual(
      goals.map((row) => row.id)
    );
    expect(
      embeddedSnapshots.map((row: { commits: number }) => row.commits)
    ).toEqual(snapshots.map((row) => row.commits));
    expect(embeddedSnapshots[0]).toEqual({
      snapshot_at: snapshots[0].snapshot_at,
      commits: 0,
    });
    expect(csv.slice(1).map((line) => Number(line.split(",")[1]))).toEqual(
      snapshots.map((row) => row.commits)
    );
  });

  it("fails without a partial ZIP if reading a later page fails", async () => {
    setupSupabase();
    const row = {
      id: "0000",
      user_id: "user-1",
      snapshot_at: null,
      commits: 1,
    };
    mockHistoryTables([], [row], { failSnapshotAfter: row.id });
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Type")).not.toBe("application/zip");
  });

  it("does not claim success when history exceeds the in-memory export budget", async () => {
    setupSupabase();
    const goals = Array.from({ length: 20_001 }, (_, i) => ({
      id: String(i).padStart(5, "0"),
      user_id: "user-1",
    }));
    mockHistoryTables(goals, []);
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Type")).not.toBe("application/zip");
  });

  // ── Audit logging ───────────────────────────────────────────────────────

  it("writes an audit log entry for a successful export", async () => {
    const { auditInsert } = setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    await GET(makeRequest());
    expect(auditInsert).toHaveBeenCalledOnce();
    const [row] = auditInsert.mock.calls[0];
    expect(row.user_id).toBe("user-1");
    expect(row.action).toBe("export");
  });

  it("releases the losing claim when rate-limited", async () => {
    const { auditInsert, auditDeleteEq } = setupSupabase({
      id: "existing-claim",
      created_at: new Date().toISOString(),
    });
    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(auditInsert).toHaveBeenCalledOnce();
    expect(auditDeleteEq).toHaveBeenCalledWith("id", "claim-1");
  });

  it("returns 503 without collecting user data when the audit claim insert fails", async () => {
    const { userSelect, auditDelete } = setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;
    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "data_export_audit") {
        return {
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: null,
                error: { message: "insert failed" },
              }),
            }),
          }),
          delete: auditDelete,
        };
      }
      return original(table);
    });

    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "Export data is unavailable" });
    expect(userSelect).not.toHaveBeenCalled();
    expect(auditDelete).not.toHaveBeenCalled();
  });

  it("lets only one of two concurrent ZIP exports through the hourly limit", async () => {
    setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;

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
          select: () => ({ single: () => inserted }),
        };
      },
      select: () => {
        const filters: Array<[string, string]> = [];
        let since = "";
        const orders: Array<[string, boolean]> = [];
        const chain: Record<string, unknown> = {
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

    const { GET } = await import("@/app/api/user/export/route");
    const [first, second] = await Promise.all([
      GET(makeRequest()),
      GET(makeRequest()),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 429]);
    const limited = first.status === 429 ? first : second;
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(rows).toHaveLength(1);
  });

  it("shares the hourly claim atomically across concurrent ZIP and JSON exports", async () => {
    setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;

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
          select: () => ({ single: () => inserted }),
        };
      },
      select: () => {
        const filters: Array<[string, string]> = [];
        let since = "";
        const orders: Array<[string, boolean]> = [];
        const chain: Record<string, unknown> = {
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

    const { GET: getZip } = await import("@/app/api/user/export/route");
    const { GET: getJson } = await import("@/app/api/user/data-export/route");
    const [zipRes, jsonRes] = await Promise.all([
      getZip(makeRequest()),
      getJson(new NextRequest("http://localhost/api/user/data-export")),
    ]);

    expect([zipRes.status, jsonRes.status].sort()).toEqual([200, 429]);
    const limited = zipRes.status === 429 ? zipRes : jsonRes;
    expect(Number(limited.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(rows).toHaveLength(1);
  });

  it("queries the correct column names for streak milestones", async () => {
    const { streakMilestonesSelect } = setupSupabase(null);
    const { GET } = await import("@/app/api/user/export/route");
    await GET(makeRequest());
    expect(streakMilestonesSelect).toHaveBeenCalledWith(
      "id, streak_count, achieved_at"
    );
  });

  // ── Webhook deliveries ──────────────────────────────────────────────────

  const ownConfig: WebhookConfigRow = {
    id: "wh-1",
    user_id: "user-1",
    name: "CI Hook",
    url: "https://example.com/hook",
    events: ["push"],
    is_enabled: true,
    created_at: "2026-11-01T00:00:00Z",
  };
  const otherConfig: WebhookConfigRow = {
    ...ownConfig,
    id: "wh-other",
    user_id: "user-2",
    name: "Other user's hook",
  };
  const ownDeliveries: DeliveryRow[] = [
    {
      id: "del-1",
      webhook_id: "wh-1",
      event: "push",
      status_code: 200,
      success: true,
      error_message: null,
      delivered_at: "2026-12-01T10:00:00Z",
    },
    {
      id: "del-2",
      webhook_id: "wh-1",
      event: "pr.merged",
      status_code: 500,
      success: false,
      error_message: "HTTP 500",
      delivered_at: "2026-12-02T12:00:00Z",
    },
  ];
  const otherDelivery: DeliveryRow = {
    id: "del-other",
    webhook_id: "wh-other",
    event: "push",
    status_code: 200,
    success: true,
    error_message: null,
    delivered_at: "2026-12-03T00:00:00Z",
  };

  it("includes webhook-deliveries.json in the ZIP and metadata without payloads", async () => {
    setupSupabase(null);
    const recorded = mockWebhookTables(
      [ownConfig, otherConfig],
      [...ownDeliveries, otherDelivery]
    );

    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);

    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const metadata = JSON.parse(strFromU8(zip["metadata.json"]));
    const deliveries = JSON.parse(strFromU8(zip["webhook-deliveries.json"]));

    expect(metadata.contents).toContain("webhook-deliveries.json");
    expect(recorded.deliverySelects.length).toBeGreaterThan(0);
    for (const columns of recorded.deliverySelects) {
      expect(columns).not.toContain("payload");
      expect(columns).not.toContain("response_body");
    }
    expect(recorded.deliveryInValues.length).toBeGreaterThan(0);
    expect(
      recorded.deliveryInValues.every(
        (ids) => ids.length === 1 && ids[0] === "wh-1"
      )
    ).toBe(true);
    expect(deliveries).toEqual([ownDeliveries[1], ownDeliveries[0]]);
  });

  it("scopes the webhook_configs lookup to the exporting user before reading deliveries", async () => {
    setupSupabase(null);
    const recorded = mockWebhookTables(
      [ownConfig, otherConfig],
      [...ownDeliveries, otherDelivery]
    );

    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);

    // The lookup itself must be filtered by the exporting user's id.
    expect(recorded.configEqCalls.length).toBeGreaterThan(0);
    expect(
      recorded.configEqCalls.every(
        ([column, value]) => column === "user_id" && value === "user-1"
      )
    ).toBe(true);
    // webhook_configs is read once (for the profile) and reused for deliveries.
    expect(recorded.configSelects).toHaveLength(1);

    // Only the exporting user's webhook ids reach webhook_deliveries.
    expect(recorded.deliveryInValues.length).toBeGreaterThan(0);
    for (const ids of recorded.deliveryInValues) {
      expect(ids).toEqual(["wh-1"]);
    }

    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const profile = JSON.parse(strFromU8(zip["profile.json"]));
    const deliveries = JSON.parse(strFromU8(zip["webhook-deliveries.json"]));
    expect(profile.webhooks.map((w: { id: string }) => w.id)).toEqual(["wh-1"]);
    expect(deliveries.map((d: { id: string }) => d.id)).toEqual([
      "del-2",
      "del-1",
    ]);
  });

  it("exports an empty webhook-deliveries.json without querying webhook_deliveries when user has no webhooks", async () => {
    setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;
    const deliveriesFrom = vi.fn(() => {
      throw new Error("webhook_deliveries should not be queried");
    });

    mocks.supabaseFrom.mockImplementation((table: string) =>
      table === "webhook_deliveries" ? deliveriesFrom() : original(table)
    );

    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(200);
    expect(deliveriesFrom).not.toHaveBeenCalled();

    const zip = unzipSync(new Uint8Array(await res.arrayBuffer()));
    const metadata = JSON.parse(strFromU8(zip["metadata.json"]));
    const deliveries = JSON.parse(strFromU8(zip["webhook-deliveries.json"]));

    expect(metadata.contents).toContain("webhook-deliveries.json");
    expect(deliveries).toEqual([]);
  });

  it("returns 503 with no ZIP when reading webhook_deliveries fails", async () => {
    const { auditDeleteEq } = setupSupabase(null);
    const original = mocks.supabaseFrom.getMockImplementation()!;

    mocks.supabaseFrom.mockImplementation((table: string) => {
      if (table === "webhook_configs") {
        const chain = buildChain({
          data: [{ id: "wh-1" }],
          error: null,
        }).chain;
        // Thenable with or without .eq(...), so a missing filter cannot crash here.
        return { ...chain, select: vi.fn().mockReturnValue(chain) };
      }
      if (table === "webhook_deliveries") {
        const query = {
          in: () => query,
          order: () => query,
          limit: () => query,
          gt: () => query,
          then: <T>(
            resolve: (result: { data: null; error: { message: string } }) => T
          ) =>
            Promise.resolve(
              resolve({
                data: null,
                error: { message: "deliveries read failed" },
              })
            ),
        };
        return { select: () => query };
      }
      return original(table);
    });

    const { GET } = await import("@/app/api/user/export/route");
    const res = await GET(makeRequest());
    expect(res.status).toBe(503);
    expect(res.headers.get("Content-Type")).not.toBe("application/zip");
    expect(auditDeleteEq).toHaveBeenCalledWith("id", "claim-1");
  });
});

// ─── CSV utilities ────────────────────────────────────────────────────────────

describe("toCsv", () => {
  it("returns empty string for an empty array", async () => {
    const { toCsv } = await import("@/lib/csv");
    expect(toCsv([])).toBe("");
  });

  it("generates a header row from the first object's keys", async () => {
    const { toCsv } = await import("@/lib/csv");
    const csv = toCsv([{ a: 1, b: 2 }]);
    const [header] = csv.split("\n");
    expect(header).toBe("a,b");
  });

  it("serialises multiple rows correctly", async () => {
    const { toCsv } = await import("@/lib/csv");
    const csv = toCsv([
      { date: "2024-01-01", count: 5 },
      { date: "2024-01-02", count: 3 },
    ]);
    const lines = csv.split("\n");
    expect(lines).toHaveLength(3);
    expect(lines[1]).toBe("2024-01-01,5");
    expect(lines[2]).toBe("2024-01-02,3");
  });

  it("wraps values containing commas in double-quotes", async () => {
    const { toCsv } = await import("@/lib/csv");
    const csv = toCsv([{ name: "Smith, John", score: 10 }]);
    expect(csv).toContain('"Smith, John"');
  });

  it("escapes double-quotes by doubling them", async () => {
    const { toCsv } = await import("@/lib/csv");
    const csv = toCsv([{ note: 'He said "hello"' }]);
    expect(csv).toContain('"He said ""hello"""');
  });

  it("renders null as an empty cell", async () => {
    const { toCsv } = await import("@/lib/csv");
    const csv = toCsv([{ a: null, b: 1 }]);
    const [, dataRow] = csv.split("\n");
    expect(dataRow).toBe(",1");
  });
});

// ─── csvCell ─────────────────────────────────────────────────────────────────

describe("csvCell", () => {
  it("returns empty string for null", async () => {
    const { csvCell } = await import("@/lib/csv");
    expect(csvCell(null)).toBe("");
  });

  it("returns empty string for undefined", async () => {
    const { csvCell } = await import("@/lib/csv");
    expect(csvCell(undefined)).toBe("");
  });

  it("returns plain string for a simple value", async () => {
    const { csvCell } = await import("@/lib/csv");
    expect(csvCell("hello")).toBe("hello");
  });

  it("quotes values that contain a comma", async () => {
    const { csvCell } = await import("@/lib/csv");
    expect(csvCell("a,b")).toBe('"a,b"');
  });

  it("quotes values that contain a newline", async () => {
    const { csvCell } = await import("@/lib/csv");
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
  });

  it("converts numbers to string without quoting", async () => {
    const { csvCell } = await import("@/lib/csv");
    expect(csvCell(42)).toBe("42");
  });
});

it("fails explicitly when an export dataset cannot be read", async () => {
  mocks.getServerSession.mockResolvedValue({
    githubId: "101",
    githubLogin: "alice",
  });
  mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  const { auditDeleteEq } = setupSupabase();
  const original = mocks.supabaseFrom.getMockImplementation()!;
  mocks.supabaseFrom.mockImplementation((table: string) =>
    table === "goals"
      ? buildChain({ data: null, error: { message: "column mismatch" } }).chain
      : original(table)
  );
  const { GET } = await import("@/app/api/user/export/route");
  const response = await GET(
    new NextRequest("http://localhost/api/user/export")
  );
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({
    error: "Export data is unavailable",
  });
  expect(auditDeleteEq).toHaveBeenCalledWith("id", "claim-1");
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
  const { GET } = await import("@/app/api/user/export/route");
  const response = await GET(makeRequest());
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  expect(JSON.parse(strFromU8(files["profile.json"]))).toMatchObject({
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
