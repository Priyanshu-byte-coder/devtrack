// @vitest-environment node
import fs from "node:fs";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const {
  createTestDatabase,
  applySchema,
} = require("../scripts/check-database.cjs");

const TOKEN_1 = "11111111-1111-4111-8111-111111111111";
const TOKEN_2 = "22222222-2222-4222-8222-222222222222";
const TOKEN_3 = "33333333-3333-4333-8333-333333333333";

describe("PostgreSQL weekly AI summary lease RPCs", () => {
  let db: {
    exec: (sql: string) => Promise<void>;
    query: <T = Record<string, unknown>>(
      sql: string,
      params?: unknown[]
    ) => Promise<{ rows: T[] }>;
    close: () => Promise<void>;
  };

  beforeAll(async () => {
    db = await createTestDatabase();
    await applySchema(db);
  });

  afterAll(async () => {
    await db.close();
  });

  beforeEach(async () => {
    await db.exec("DELETE FROM public.users;");
    await db.exec(`
      INSERT INTO public.users (id, github_id, github_login)
      VALUES
        ('u1', '101', 'alice'),
        ('u2', '202', 'bob');
    `);
  });

  it("enforces exclusive claims for the same user and isolates different users", async () => {
    const first = await db.query<{ result: { status: string } }>(
      "SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result",
      ["u1", TOKEN_1]
    );
    expect(first.rows[0].result.status).toBe("claimed");

    const competing = await db.query<{ result: { status: string } }>(
      "SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result",
      ["u1", TOKEN_2]
    );
    expect(competing.rows[0].result.status).toBe("in_progress");

    const otherUser = await db.query<{ result: { status: string } }>(
      "SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result",
      ["u2", TOKEN_3]
    );
    expect(otherUser.rows[0].result.status).toBe("claimed");
  });

  it("returns not_found for unknown user IDs", async () => {
    const res = await db.query<{ result: { status: string } }>(
      "SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result",
      ["missing-user", TOKEN_1]
    );
    expect(res.rows[0].result.status).toBe("not_found");
  });

  it("allows reclaiming an expired lease (crash recovery)", async () => {
    await db.query("SELECT public.claim_weekly_ai_summary($1, $2, 120)", [
      "u1",
      TOKEN_1,
    ]);
    await db.exec(
      "UPDATE public.users SET ai_summary_lease_until = now() - interval '1 second' WHERE id = 'u1'"
    );

    const reclaimed = await db.query<{ result: { status: string } }>(
      "SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result",
      ["u1", TOKEN_2]
    );
    expect(reclaimed.rows[0].result.status).toBe("claimed");
  });

  it("enforces token fencing on release and completion", async () => {
    await db.query("SELECT public.claim_weekly_ai_summary($1, $2, 120)", [
      "u1",
      TOKEN_1,
    ]);

    const wrongRelease = await db.query<{ released: boolean }>(
      "SELECT public.release_weekly_ai_summary($1, $2) AS released",
      ["u1", TOKEN_2]
    );
    expect(wrongRelease.rows[0].released).toBe(false);

    const wrongComplete = await db.query<{
      result: { completed: boolean };
    }>("SELECT public.complete_weekly_ai_summary($1, $2) AS result", [
      "u1",
      TOKEN_2,
    ]);
    expect(wrongComplete.rows[0].result.completed).toBe(false);

    // Original lease is still intact
    const stillActive = await db.query<{ result: { status: string } }>(
      "SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result",
      ["u1", TOKEN_3]
    );
    expect(stillActive.rows[0].result.status).toBe("in_progress");

    // Matching token can release without touching last_ai_summary_at
    const rightRelease = await db.query<{ released: boolean }>(
      "SELECT public.release_weekly_ai_summary($1, $2) AS released",
      ["u1", TOKEN_1]
    );
    expect(rightRelease.rows[0].released).toBe(true);

    const rowAfterRelease = await db.query<{
      last_ai_summary_at: string | null;
      ai_summary_lease_token: string | null;
    }>(
      "SELECT last_ai_summary_at, ai_summary_lease_token FROM public.users WHERE id = 'u1'"
    );
    expect(rowAfterRelease.rows[0].last_ai_summary_at).toBeNull();
    expect(rowAfterRelease.rows[0].ai_summary_lease_token).toBeNull();
  });

  it("enforces the 24-hour quota after completion and resets after 24 hours", async () => {
    await db.query("SELECT public.claim_weekly_ai_summary($1, $2, 120)", [
      "u1",
      TOKEN_1,
    ]);
    const complete = await db.query<{
      result: {
        completed: boolean;
        generated_at: string;
        rate_limit_reset: string;
      };
    }>("SELECT public.complete_weekly_ai_summary($1, $2) AS result", [
      "u1",
      TOKEN_1,
    ]);
    expect(complete.rows[0].result.completed).toBe(true);
    expect(complete.rows[0].result.generated_at).toBeTruthy();
    expect(complete.rows[0].result.rate_limit_reset).toBeTruthy();

    const blocked = await db.query<{
      result: { status: string; reset_at: string };
    }>("SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result", [
      "u1",
      TOKEN_2,
    ]);
    expect(blocked.rows[0].result.status).toBe("rate_limited");
    expect(blocked.rows[0].result.reset_at).toBeTruthy();

    await db.exec(
      "UPDATE public.users SET last_ai_summary_at = now() - interval '24 hours 1 second' WHERE id = 'u1'"
    );
    const allowedAgain = await db.query<{ result: { status: string } }>(
      "SELECT public.claim_weekly_ai_summary($1, $2, 120) AS result",
      ["u1", TOKEN_3]
    );
    expect(allowedAgain.rows[0].result.status).toBe("claimed");
  });

  it("is idempotent when the migration runs twice and restricts RPC privileges to service_role", async () => {
    const migrationSql = fs.readFileSync(
      "supabase/migrations/20261205000000_weekly_summary_lease.sql",
      "utf8"
    );
    await expect(db.exec(migrationSql)).resolves.not.toThrow();

    const fns = [
      "claim_weekly_ai_summary(text, uuid, integer)",
      "complete_weekly_ai_summary(text, uuid)",
      "release_weekly_ai_summary(text, uuid)",
    ];
    for (const sig of fns) {
      const { rows } = await db.query<{
        anon_exec: boolean;
        auth_exec: boolean;
        service_exec: boolean;
      }>(
        `SELECT
           has_function_privilege('anon', $1, 'EXECUTE') AS anon_exec,
           has_function_privilege('authenticated', $1, 'EXECUTE') AS auth_exec,
           has_function_privilege('service_role', $1, 'EXECUTE') AS service_exec`,
        [sig]
      );
      expect(rows[0].anon_exec).toBe(false);
      expect(rows[0].auth_exec).toBe(false);
      expect(rows[0].service_exec).toBe(true);
    }
  });
});
