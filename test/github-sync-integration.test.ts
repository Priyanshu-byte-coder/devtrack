// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import type { PGlite } from "@electric-sql/pglite";

const require = createRequire(import.meta.url);
const { createTestDatabase, applySchema } =
  require("../scripts/check-database.cjs") as {
    createTestDatabase: () => Promise<PGlite>;
    applySchema: (db: PGlite) => Promise<void>;
  };

describe("github sync PostgreSQL integration (PGlite)", () => {
  let db: PGlite;

  beforeAll(async () => {
    db = await createTestDatabase();
    await applySchema(db);
    await db.exec(`
      INSERT INTO users(id, github_id, github_login) VALUES
        ('user-a', '1001', 'alice'),
        ('user-b', '1002', 'bob');
    `);
  });

  afterAll(async () => {
    await db?.close();
  });

  it("enforces RLS and revokes browser role privileges on sync tables and RPCs", async () => {
    for (const table of ["github_sync_checkpoints", "github_synced_commits"]) {
      const { rows } = await db.query<{
        anon_sel: boolean;
        auth_sel: boolean;
      }>(
        `SELECT has_table_privilege('anon', $1, 'SELECT') AS anon_sel,
                has_table_privilege('authenticated', $1, 'SELECT') AS auth_sel`,
        [table]
      );
      expect(rows[0]).toEqual({ anon_sel: false, auth_sel: false });
    }

    for (const fn of [
      "acquire_github_sync_lease(text,text,text,text,uuid,integer)",
      "commit_github_sync_page(text,text,text,text,uuid,jsonb,text,timestamptz,integer,timestamptz)",
      "release_github_sync_lease(text,text,text,text,uuid,text,text,boolean,timestamptz,text,text,integer,timestamptz,text,text,integer,timestamptz,timestamptz)",
    ]) {
      const { rows } = await db.query<{ allowed: boolean }>(
        `SELECT has_function_privilege('anon', $1, 'EXECUTE') AS allowed`,
        [fn]
      );
      expect(rows[0].allowed).toBe(false);
    }
  });

  it("handles concurrent sync leases safely and allows reclaiming expired leases", async () => {
    const lease1 = "11111111-1111-1111-1111-111111111111";
    const lease2 = "22222222-2222-2222-2222-222222222222";
    const lease3 = "33333333-3333-3333-3333-333333333333";

    const first = await db.query<{ result: { acquired: boolean } }>(
      `SELECT acquire_github_sync_lease('user-a', '1001', 'alice/app', 'commits', $1::uuid, 120) AS result`,
      [lease1]
    );
    expect(first.rows[0].result.acquired).toBe(true);

    // Concurrent attempt while lease1 is still valid must be rejected.
    const concurrent = await db.query<{ result: { acquired: boolean } }>(
      `SELECT acquire_github_sync_lease('user-a', '1001', 'alice/app', 'commits', $1::uuid, 120) AS result`,
      [lease2]
    );
    expect(concurrent.rows[0].result.acquired).toBe(false);

    // Simulate expired lease (crashed worker) -> new worker can safely reclaim.
    await db.exec(`
      UPDATE github_sync_checkpoints
      SET lease_until = now() - interval '10 seconds'
      WHERE user_id = 'user-a' AND repo_full_name = 'alice/app';
    `);

    const reclaimed = await db.query<{ result: { acquired: boolean } }>(
      `SELECT acquire_github_sync_lease('user-a', '1001', 'alice/app', 'commits', $1::uuid, 120) AS result`,
      [lease3]
    );
    expect(reclaimed.rows[0].result.acquired).toBe(true);

    // Stale worker (lease1) cannot release lease3.
    const staleRelease = await db.query<{ result: { released: boolean } }>(
      `SELECT release_github_sync_lease('user-a', '1001', 'alice/app', 'commits', $1::uuid, 'error') AS result`,
      [lease1]
    );
    expect(staleRelease.rows[0].result.released).toBe(false);

    const activeRelease = await db.query<{ result: { released: boolean } }>(
      `SELECT release_github_sync_lease('user-a', '1001', 'alice/app', 'commits', $1::uuid, 'idle') AS result`,
      [lease3]
    );
    expect(activeRelease.rows[0].result.released).toBe(true);
  });

  it("commits pages atomically, prevents duplicate SHAs, and rolls back cursor on invalid commit data", async () => {
    const lease = "44444444-4444-4444-4444-444444444444";

    await db.query(
      `SELECT acquire_github_sync_lease('user-a', '1001', 'alice/lib', 'commits', $1::uuid, 120)`,
      [lease]
    );

    const commits = [
      {
        sha: "sha-100",
        authored_at: "2026-12-10T10:00:00Z",
        message_headline: "init",
        html_url: "https://github.com/alice/lib/commit/sha-100",
        repo_url: "https://github.com/alice/lib",
        repo_description: "Library",
      },
    ];

    // First commit inserts 1 row and advances cursor to cursor-1.
    const page1 = await db.query<{
      result: {
        committed: boolean;
        inserted: number;
        checkpoint: { cursor: string; items_synced: number };
      };
    }>(
      `SELECT commit_github_sync_page('user-a', '1001', 'alice/lib', 'commits', $1::uuid, $2::jsonb, 'cursor-1', '2026-12-01T00:00:00Z', 4999, null) AS result`,
      [lease, JSON.stringify(commits)]
    );
    expect(page1.rows[0].result.committed).toBe(true);
    expect(page1.rows[0].result.inserted).toBe(1);
    expect(page1.rows[0].result.checkpoint.cursor).toBe("cursor-1");
    expect(page1.rows[0].result.checkpoint.items_synced).toBe(1);

    // Replaying the same SHA must be idempotent (0 inserted).
    const replay = await db.query<{
      result: {
        committed: boolean;
        inserted: number;
        checkpoint: { items_synced: number };
      };
    }>(
      `SELECT commit_github_sync_page('user-a', '1001', 'alice/lib', 'commits', $1::uuid, $2::jsonb, 'cursor-1', '2026-12-01T00:00:00Z', 4998, null) AS result`,
      [lease, JSON.stringify(commits)]
    );
    expect(replay.rows[0].result.inserted).toBe(0);
    expect(replay.rows[0].result.checkpoint.items_synced).toBe(1);

    // Invalid timestamp inside p_commits must roll back the entire transaction so cursor stays at cursor-1.
    const badCommits = [
      {
        sha: "sha-101",
        authored_at: "not-a-valid-timestamp",
        message_headline: "broken",
        html_url: "u",
        repo_url: "u",
      },
    ];
    await expect(
      db.query(
        `SELECT commit_github_sync_page('user-a', '1001', 'alice/lib', 'commits', $1::uuid, $2::jsonb, 'cursor-should-rollback', null, null, null)`,
        [lease, JSON.stringify(badCommits)]
      )
    ).rejects.toThrow();

    const cpAfterRollback = await db.query<{
      cursor: string;
      items_synced: number;
    }>(
      `SELECT cursor, items_synced FROM github_sync_checkpoints WHERE user_id = 'user-a' AND repo_full_name = 'alice/lib'`
    );
    expect(cpAfterRollback.rows[0]).toEqual({
      cursor: "cursor-1",
      items_synced: 1,
    });

    await db.query(
      `SELECT release_github_sync_lease('user-a', '1001', 'alice/lib', 'commits', $1::uuid, 'completed', null, true, '2026-12-10T10:00:00Z', null, null, 0, null, null, null, 4998, null, '2026-12-10T10:05:00Z')`,
      [lease]
    );
  });

  it("isolates user checkpoints and cascades deletion via delete_app_user", async () => {
    const leaseB = "55555555-5555-5555-5555-555555555555";
    await db.query(
      `SELECT acquire_github_sync_lease('user-b', '1002', 'bob/repo', 'commits', $1::uuid, 120)`,
      [leaseB]
    );
    await db.query(
      `SELECT commit_github_sync_page('user-b', '1002', 'bob/repo', 'commits', $1::uuid, $2::jsonb, null, null, null, null)`,
      [
        leaseB,
        JSON.stringify([
          {
            sha: "bob-sha-1",
            authored_at: "2026-12-10T09:00:00Z",
            message_headline: "bob commit",
            html_url: "u",
            repo_url: "u",
          },
        ]),
      ]
    );
    await db.query(
      `SELECT release_github_sync_lease('user-b', '1002', 'bob/repo', 'commits', $1::uuid, 'completed')`,
      [leaseB]
    );

    // Deleting user-a must leave user-b's checkpoints and commits untouched.
    await db.query(`SELECT delete_app_user('user-a', '1001')`);

    const userACheckpoints = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM github_sync_checkpoints WHERE user_id = 'user-a'`
    );
    const userACommits = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM github_synced_commits WHERE user_id = 'user-a'`
    );
    const userBCheckpoints = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM github_sync_checkpoints WHERE user_id = 'user-b'`
    );
    const userBCommits = await db.query<{ count: number }>(
      `SELECT count(*)::int AS count FROM github_synced_commits WHERE user_id = 'user-b'`
    );

    expect(userACheckpoints.rows[0].count).toBe(0);
    expect(userACommits.rows[0].count).toBe(0);
    expect(userBCheckpoints.rows[0].count).toBe(1);
    expect(userBCommits.rows[0].count).toBe(1);
  });
});
