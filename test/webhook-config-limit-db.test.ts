import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

describe("webhook configuration limit", () => {
  let db: PGlite;

  beforeEach(async () => {
    db = new PGlite();
    await db.exec(`CREATE TABLE users (id text PRIMARY KEY);
      CREATE TABLE webhook_configs (id text PRIMARY KEY, user_id text NOT NULL REFERENCES users(id));
      INSERT INTO users VALUES ('a'), ('b');`);
    const migration = await readFile(
      "supabase/migrations/20261216000000_webhook_limit.sql",
      "utf8"
    );
    await db.exec(migration);
    await db.exec(migration);
  }, 30000);

  afterEach(async () => {
    await db?.close();
  });

  it("allows five per user and rejects a sixth without changing other users", async () => {
    await db.exec(
      "INSERT INTO webhook_configs SELECT n::text, 'a' FROM generate_series(1, 5) n"
    );
    await expect(
      db.exec("INSERT INTO webhook_configs VALUES ('6', 'a')")
    ).rejects.toThrow("webhook_limit_reached");
    await db.exec("INSERT INTO webhook_configs VALUES ('other', 'b')");
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM webhook_configs WHERE user_id = 'a'"
    );
    expect(rows[0].count).toBe(5);
  });

  it("checks ownership transfers and allows a replacement after deletion", async () => {
    await db.exec(`INSERT INTO webhook_configs SELECT n::text, 'a' FROM generate_series(1, 5) n;
      INSERT INTO webhook_configs VALUES ('other', 'b');`);
    await expect(
      db.exec("UPDATE webhook_configs SET user_id = 'a' WHERE id = 'other'")
    ).rejects.toThrow("webhook_limit_reached");
    await db.exec(`UPDATE webhook_configs SET user_id = 'a' WHERE id = '1';
      DELETE FROM webhook_configs WHERE id = '1';
      UPDATE webhook_configs SET user_id = 'a' WHERE id = 'other';`);
    const { rows } = await db.query<{ count: number }>(
      "SELECT count(*)::int AS count FROM webhook_configs WHERE user_id = 'a'"
    );
    expect(rows[0].count).toBe(5);
  });
});
