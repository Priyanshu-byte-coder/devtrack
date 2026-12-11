import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Regression tests for the public "Weekly Goal Progress" card.
 *
 * `fetchPublicProfile` decides whether to load weekly goal progress from
 * `user.show_weekly_goals`, which comes from `getUserByUsername`. The fake
 * Supabase client below behaves like PostgREST: a row only contains the
 * columns named in `.select(...)`. A column that is missing from the select
 * list therefore reads as `undefined`, exactly as it does in production.
 */

type Row = Record<string, unknown>;

const state = vi.hoisted(() => ({
  users: [] as Row[],
  goals: [] as Row[],
  missingColumns: new Set<string>(),
  selects: [] as Array<{ table: string; columns: string }>,
}));

vi.mock("@supabase/supabase-js", () => {
  function query(table: string) {
    let columns = "*";
    const filters: Array<(row: Row) => boolean> = [];
    let single = false;

    const rows = () =>
      table === "users" ? state.users : table === "goals" ? state.goals : [];

    const project = (row: Row) => {
      if (columns.trim() === "*") return { ...row };
      return Object.fromEntries(
        columns
          .split(",")
          .map((c) => c.trim())
          .filter(Boolean)
          .map((c) => [c, row[c]])
      );
    };

    const run = () => {
      const requested = columns.split(",").map((c) => c.trim());
      const missing = requested.find((c) => state.missingColumns.has(c));
      if (table === "users" && missing) {
        return {
          data: null,
          error: {
            code: "42703",
            message: `column users.${missing} does not exist`,
          },
        };
      }
      const matched = rows().filter((row) => filters.every((f) => f(row)));
      if (single) {
        if (matched.length !== 1) {
          return {
            data: null,
            error: { code: "PGRST116", message: "no rows" },
          };
        }
        return { data: project(matched[0]), error: null };
      }
      return { data: matched.map(project), error: null };
    };

    const builder: Record<string, unknown> = {
      select(cols = "*") {
        columns = cols;
        state.selects.push({ table, columns: cols });
        return builder;
      },
      eq(col: string, value: unknown) {
        filters.push((row) => row[col] === value);
        return builder;
      },
      ilike(col: string, value: string) {
        filters.push(
          (row) => String(row[col]).toLowerCase() === value.toLowerCase()
        );
        return builder;
      },
      in(col: string, values: unknown[]) {
        filters.push((row) => values.includes(row[col]));
        return builder;
      },
      order: () => builder,
      limit: () => builder,
      gte: () => builder,
      lte: () => builder,
      maybeSingle() {
        single = true;
        return builder;
      },
      single() {
        single = true;
        return builder;
      },
      then(
        resolve: (value: unknown) => unknown,
        reject?: (e: unknown) => unknown
      ) {
        return Promise.resolve(run()).then(resolve, reject);
      },
    };
    return builder;
  }

  return {
    createClient: () => ({
      from: (table: string) => query(table),
      rpc: () => Promise.resolve({ data: null, error: null }),
    }),
  };
});

vi.mock("@/lib/github-achievements", () => ({
  syncGitHubAchievementsForUser: vi
    .fn()
    .mockResolvedValue({ achievements: [], syncedAt: null, error: null }),
  getCachedGitHubAchievements: vi.fn(),
}));

vi.mock("@/lib/pinned-repos", () => ({
  fetchPinnedRepoDetails: vi.fn().mockResolvedValue([]),
}));

vi.mock("@/lib/upstash-rest", () => ({
  getUpstashConfig: vi.fn(() => null),
  upstashRateLimitFixedWindow: vi.fn(),
}));

const ALICE: Row = {
  id: "550e8400-e29b-41d4-a716-446655440000",
  github_id: "12345",
  github_login: "alice",
  bio: null,
  is_public: true,
  pinned_repos: [],
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  is_sponsor: false,
  timezone: "UTC",
  show_weekly_goals: true,
};

const WEEKLY_GOALS: Row[] = [
  { user_id: ALICE.id, recurrence: "weekly", current: 5, target: 5 },
  { user_id: ALICE.id, recurrence: "weekly", current: 2, target: 4 },
  { user_id: ALICE.id, recurrence: "weekly", current: 3, target: 3 },
  { user_id: ALICE.id, recurrence: "weekly", current: 0, target: 1 },
];

function stubGitHubFetch() {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockImplementation((url: string) => {
      const isRepos =
        typeof url === "string" &&
        url.includes("/users/") &&
        url.includes("/repos");
      return Promise.resolve(
        new Response(
          JSON.stringify(isRepos ? [] : { items: [], total_count: 0 }),
          { status: 200, headers: { "content-type": "application/json" } }
        )
      );
    })
  );
}

async function load() {
  const admin = await import("@/lib/supabase-admin");
  const profile = await import("@/lib/public-profile-data");
  return { getUserByUsername: admin.getUserByUsername, ...profile };
}

describe("public weekly goal progress", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://example.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "service-role-test-key");
    vi.stubEnv("GITHUB_TOKEN", "");
    vi.stubEnv("GITHUB_APP_ID", "");
    vi.stubEnv("GITHUB_APP_PRIVATE_KEY", "");
    vi.stubEnv("GITHUB_APP_INSTALLATION_ID", "");
    state.users = [{ ...ALICE }];
    state.goals = WEEKLY_GOALS.map((goal) => ({ ...goal }));
    state.missingColumns = new Set();
    state.selects = [];
    stubGitHubFetch();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("getUserByUsername selects show_weekly_goals", async () => {
    const { getUserByUsername } = await load();
    const user = await getUserByUsername("alice");

    expect(user?.show_weekly_goals).toBe(true);
    const userSelect = state.selects.find((s) => s.table === "users");
    expect(userSelect?.columns.split(",")).toContain("show_weekly_goals");
  });

  it("returns the weekly goal completion rate when the owner opted in", async () => {
    const { fetchPublicProfile } = await load();
    const profile = await fetchPublicProfile("alice");

    expect(profile?.weeklyGoalProgress).toEqual({
      completed: 2,
      total: 4,
      percentage: 50,
    });
  });

  it("hides weekly goal progress when the owner has not opted in", async () => {
    state.users = [{ ...ALICE, show_weekly_goals: false }];
    const { fetchPublicProfile } = await load();
    const profile = await fetchPublicProfile("alice");

    expect(profile).not.toBeNull();
    expect(profile?.weeklyGoalProgress).toBeNull();
    expect(state.selects.some((s) => s.table === "goals")).toBe(false);
  });

  it("still loads the profile, without the card, on a database that lacks the column", async () => {
    state.missingColumns = new Set(["show_weekly_goals"]);
    const { getUserByUsername, fetchPublicProfile } = await load();

    const user = await getUserByUsername("alice");
    expect(user?.github_login).toBe("alice");
    expect(user?.show_weekly_goals).toBeUndefined();

    const profile = await fetchPublicProfile("alice");
    expect(profile).not.toBeNull();
    expect(profile?.weeklyGoalProgress).toBeNull();
  });
});
