// Runs against disposable PostgreSQL WASM; never connects to the configured live database.
const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");

const MIGRATIONS_DIR = "supabase/migrations";
const BASELINE = "20261011000000_canonical_schema.sql";
// Baseline tables plus those added by later migrations.
const EXPECTED_TABLES = 45;

/**
 * Migrations after the squashed baseline, in version order. schema.sql stays
 * byte-identical to the baseline (it has already been applied to production),
 * so new schema changes live only in these files.
 */
function laterMigrations() {
  return fs
    .readdirSync(MIGRATIONS_DIR)
    .filter((f) => /^\d{14}_[a-z0-9_]+\.sql$/.test(f) && f > BASELINE)
    .sort()
    .map((f) => ({ name: f, sql: fs.readFileSync(path.join(MIGRATIONS_DIR, f), "utf8") }));
}

/** The full current schema: the baseline, then every later migration in order. */
async function applySchema(db) {
  await db.exec(fs.readFileSync("supabase/schema.sql", "utf8"));
  for (const { sql } of laterMigrations()) await db.exec(sql);
}

async function createTestDatabase() {
  const db = new PGlite();
  await db.exec(`CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;
    CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS 'SELECT NULL::uuid';`);
  return db;
}
async function main() {
  const db = await createTestDatabase();
  try {
    const schema = fs.readFileSync("supabase/schema.sql", "utf8");
    const migration = fs.readFileSync(
      "supabase/migrations/20261011000000_canonical_schema.sql",
      "utf8"
    );
    assert.equal(
      schema,
      migration,
      "Bootstrap and baseline migration must match"
    );
    await db.exec(schema);
    await db.exec(schema);
    // Later migrations must also be safe to run twice.
    for (const { name, sql } of laterMigrations()) {
      await db.exec(sql);
      await db.exec(sql).catch((err) => {
        throw new Error(`${name} is not repeatable: ${err.message}`);
      });
    }
    const { rows: tables } = await db.query(
      `SELECT tablename, rowsecurity FROM pg_tables WHERE schemaname = 'public'`
    );
    assert.equal(tables.length, EXPECTED_TABLES);
    for (const table of tables) {
      assert.equal(
        table.rowsecurity,
        true,
        `${table.tablename}: RLS must be enabled`
      );
      const {
        rows: [grants],
      } = await db.query(
        `SELECT has_table_privilege('anon', $1, 'SELECT') AS anon_access,
        has_table_privilege('authenticated', $1, 'SELECT') AS browser_access`,
        [table.tablename]
      );
      assert.equal(grants.anon_access, false);
      assert.equal(grants.browser_access, false);
    }
    await db.exec(`INSERT INTO users(id, github_id, github_login) VALUES ('u1', '101', 'owner');
      INSERT INTO collaboration_rooms(id,name,repo_owner,repo_name,created_by) VALUES ('11111111-1111-1111-1111-111111111111','room','owner','repo','owner');
      INSERT INTO room_invitations(id,room_id,github_username,github_id,invited_by) VALUES ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','member','202','owner');`);
    const respond = (id) =>
      db.query(
        `SELECT respond_to_room_invitation('22222222-2222-2222-2222-222222222222',$1,true) AS result`,
        [id]
      );
    assert.equal(
      (await respond("999")).rows[0].result,
      null,
      "Display name impersonation must not authorize an invite"
    );
    assert.equal((await respond("202")).rows[0].result.status, "accepted");
    assert.equal(
      (await respond("202")).rows[0].result,
      null,
      "Already accepted invitation cannot be replayed"
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS count FROM room_members"))
        .rows[0].count,
      1
    );
    await assert.rejects(
      db.exec(`SET ROLE anon; SELECT * FROM users;`),
      /permission denied/
    );
    await db.exec("RESET ROLE;");
    await db.exec(`INSERT INTO goals(id,user_id,title,target,current,recurrence,period_start) VALUES ('g1','u1','weekly',10,12,'weekly','2026-09-28');
      SELECT rollover_goals('u1','2026-10-11T12:00:00Z'); SELECT rollover_goals('u1','2026-10-11T12:00:00Z');`);
    const history = (
      await db.query("SELECT * FROM goal_history WHERE goal_id='g1'")
    ).rows;
    assert.equal(
      history.length,
      1,
      "Concurrent/repeated rollovers must not duplicate history"
    );
    assert.equal(history[0].achieved, 12);
    assert.equal(
      (await db.query("SELECT current FROM goals WHERE id='g1'")).rows[0]
        .current,
      0
    );
    await db.exec(`INSERT INTO users(id,github_id,github_login) VALUES ('u2','202','member');
      INSERT INTO room_members(room_id,github_username,github_id,role) VALUES ('11111111-1111-1111-1111-111111111111','owner','101','owner');
      INSERT INTO collaboration_rooms(id,name,repo_owner,repo_name,created_by) VALUES ('33333333-3333-3333-3333-333333333333','other','member','repo','member');
      INSERT INTO room_members(room_id,github_username,github_id,role) VALUES ('33333333-3333-3333-3333-333333333333','member','202','owner');
      INSERT INTO room_messages(room_id,sender_username,sender_github_id,content) VALUES ('33333333-3333-3333-3333-333333333333','old-handle','101','remove'),('33333333-3333-3333-3333-333333333333','member','202','keep');`);
    const deleteUser = (githubId) =>
      db.query("SELECT delete_app_user('u1',$1) AS deleted", [githubId]);
    assert.equal(
      (await deleteUser("202")).rows[0].deleted,
      false,
      "A different stable ID cannot delete this account"
    );
    await db.exec(`CREATE FUNCTION reject_test_deletion() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'test failure'; END $$;
      CREATE TRIGGER reject_deletion BEFORE DELETE ON users FOR EACH ROW EXECUTE FUNCTION reject_test_deletion();`);
    await assert.rejects(deleteUser("101"), /test failure/);
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM collaboration_rooms"))
        .rows[0].n,
      2,
      "Failed deletion rolls back the earlier room deletion"
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM room_messages")).rows[0]
        .n,
      2,
      "Failed deletion rolls back authored message removal"
    );
    await db.exec(
      "DROP TRIGGER reject_deletion ON users; DROP FUNCTION reject_test_deletion();"
    );
    assert.equal((await deleteUser("101")).rows[0].deleted, true);
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM users")).rows[0].n,
      1
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM goals")).rows[0].n,
      0
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM goal_history")).rows[0].n,
      0
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM collaboration_rooms"))
        .rows[0].n,
      1
    );
    assert.equal(
      (await db.query("SELECT sender_github_id FROM room_messages")).rows[0]
        .sender_github_id,
      "202"
    );
    assert.equal(
      (
        await db.query(
          "SELECT has_function_privilege('anon', 'delete_app_user(text,text)', 'EXECUTE') AS allowed"
        )
      ).rows[0].allowed,
      false
    );
    console.log(
      `Database checks passed: repeatable ${EXPECTED_TABLES}-table bootstrap, RLS, browser grants, stable identity, atomic invitations, rollover and account deletion with rollback.`
    );
  } finally {
    await db.close();
  }
}
async function checkLegacyUpgrade() {
  const db = await createTestDatabase();
  try {
    const legacy = fs.readFileSync("supabase/legacy-schema.sql", "utf8");
    await db.exec(legacy);
    await db.exec(`INSERT INTO users(id,github_id,github_login) VALUES ('11111111-1111-1111-1111-111111111111','999','legacy');
    INSERT INTO goals(id,user_id,title,target,current) VALUES ('22222222-2222-2222-2222-222222222222','11111111-1111-1111-1111-111111111111','preserve',10,4);
    DROP TABLE goal_history; -- empty disposable fixture, emulate the older variant
    CREATE TABLE goal_history(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,goal_id uuid NOT NULL,period_start date NOT NULL,period_end date NOT NULL,target numeric NOT NULL,achieved numeric NOT NULL,completed boolean NOT NULL,created_at timestamptz DEFAULT now());
    INSERT INTO goal_history(user_id,goal_id,period_start,period_end,target,achieved,completed) VALUES('11111111-1111-1111-1111-111111111111','22222222-2222-2222-2222-222222222222','2026-09-01','2026-09-30',10,4,false);
    CREATE TABLE milestones(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),user_id uuid NOT NULL,title text NOT NULL,description text DEFAULT '',target_value integer NOT NULL,current_value integer DEFAULT 0,unit text DEFAULT 'units',target_date date NOT NULL,category text DEFAULT 'custom',created_at timestamptz DEFAULT now());
    INSERT INTO milestones(user_id,title,target_value,target_date) VALUES('11111111-1111-1111-1111-111111111111','preserve',10,'2026-12-01');`);
    await applySchema(db);
    await applySchema(db);
    assert.equal(
      (await db.query("SELECT achieved FROM goal_history")).rows[0].achieved,
      4
    );
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM milestones")).rows[0].n,
      1
    );
    assert.equal(
      (await db.query("SELECT current FROM goals WHERE title='preserve'"))
        .rows[0].current,
      4
    );
    assert.equal(
      (
        await db.query(
          "SELECT data_type FROM information_schema.columns WHERE table_name='milestones' AND column_name='user_id'"
        )
      ).rows[0].data_type,
      "text"
    );
    console.log(
      "Legacy upgrade checks passed: existing users, goals, UUID history and milestones preserved."
    );
  } finally {
    await db.close();
  }
}
async function checkGamification() {
  const db = await createTestDatabase();
  try {
    await applySchema(db);
    const uid = "33333333-3333-3333-3333-333333333333";
    await db.exec(`INSERT INTO users(id,github_id,github_login) VALUES ('${uid}','777','player');
      INSERT INTO user_progress(user_id,xp,level,tier,best_tier,best_rank) VALUES ('${uid}',5000,12,'gold','gold',3);`);

    // Progress never regresses, even if a later update reports less.
    await db.exec(`UPDATE user_progress SET xp=100, level=2, tier='bronze', best_tier='bronze', best_rank=9 WHERE user_id='${uid}'`);
    let row = (await db.query(`SELECT * FROM user_progress WHERE user_id='${uid}'`)).rows[0];
    assert.equal(Number(row.xp), 5000, "xp must not decrease");
    assert.equal(row.level, 12, "level must not decrease");
    assert.equal(row.best_rank, 3, "best_rank keeps the best (lowest) rank");
    assert.equal(row.best_tier, "gold", "best_tier must not regress");
    assert.equal(row.tier, "bronze", "current tier may fall");

    // ...but it does move forward.
    await db.exec(`UPDATE user_progress SET xp=9000, level=18, best_tier='diamond', best_rank=1 WHERE user_id='${uid}'`);
    row = (await db.query(`SELECT * FROM user_progress WHERE user_id='${uid}'`)).rows[0];
    assert.equal(Number(row.xp), 9000);
    assert.equal(row.best_rank, 1);
    assert.equal(row.best_tier, "diamond");

    // Constraints reject impossible values.
    await assert.rejects(
      db.exec(`INSERT INTO leaderboard_snapshots(user_id,period,captured_on,rank,score_v2,tier) VALUES ('${uid}','week','2026-11-01',1,1001,'gold')`),
      "score_v2 above 1000 must be rejected"
    );
    await assert.rejects(
      db.exec(`INSERT INTO season_results(season,user_id,rank,score_v2,tier) VALUES ('2026-13','${uid}',1,500,'gold')`),
      "an invalid season month must be rejected"
    );

    // Deleting the account removes every gamification row.
    await db.exec(`INSERT INTO leaderboard_snapshots(user_id,period,captured_on,rank,score_v2,tier) VALUES ('${uid}','week','2026-11-01',1,640,'platinum');
      INSERT INTO season_results(season,user_id,rank,score_v2,tier) VALUES ('2026-10','${uid}',1,640,'platinum');`);
    await db.query("SELECT delete_app_user($1,$2)", [uid, "777"]);
    for (const table of ["user_progress", "leaderboard_snapshots", "season_results"]) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table} WHERE user_id=$1`, [uid]);
      assert.equal(rows[0].n, 0, `${table} rows must be removed with the account`);
    }
    console.log(
      "Gamification checks passed: progress never regresses, constraints hold, account deletion cascades."
    );
  } finally {
    await db.close();
  }
}

async function checkAdminPanel() {
  const db = await createTestDatabase();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const player = (id) =>
    one("SELECT leaderboard_opt_in AS listed FROM users WHERE id=$1", [id]);
  const hide = (id) =>
    one("SELECT admin_hide_player($1,'Automated commits','1','boss') AS r", [id]);
  const restore = (id) =>
    one("SELECT admin_restore_player($1,'Checked, all real','1','boss') AS r", [id]);
  const list = async (filters) =>
    (await one("SELECT admin_list_players($1) AS r", [JSON.stringify(filters)])).r;
  const ids = async (filters) => (await list(filters)).rows.map((r) => r.id);
  const jobs = async () =>
    Object.fromEntries(
      (await one("SELECT admin_list_jobs() AS r")).r.map((job) => [job.name, job])
    );
  try {
    // The panel works on its own migration too, before parts 2 and 3.
    await db.exec(fs.readFileSync("supabase/schema.sql", "utf8"));
    for (const { name, sql } of laterMigrations())
      if (name < "20270103") await db.exec(sql);
    await db.exec("INSERT INTO users(id,github_id,github_login) VALUES ('solo','1','solo')");
    assert.deepEqual(await ids({ sort: "rate" }), ["solo"]);
    assert.equal((await one("SELECT admin_get_player('solo') AS r")).r.login, "solo");
    assert.equal((await one("SELECT admin_overview() AS r")).r.players, 1);
    await db.exec("DELETE FROM users");

    await applySchema(db);
    // Each function is in one file, so running any of them again undoes nothing.
    const functions = async () =>
      (await db.query(`SELECT oid::regprocedure::text AS name, prosrc FROM pg_proc
        WHERE pronamespace='public'::regnamespace ORDER BY 1`)).rows;
    const newest = await functions();
    for (const { name, sql } of laterMigrations().filter((m) => m.name >= "20270102")) {
      await db.exec(sql);
      assert.deepEqual(await functions(), newest, `${name}, run again alone`);
    }
    await db.exec(`INSERT INTO users(id,github_id,github_login,email,is_public,leaderboard_opt_in,country,created_at) VALUES
        ('a','11','Alice','alice@example.com',true,true,'IN',now()),
        ('b','12','bot_ten%',NULL,true,true,'US',now()-interval '40 days'),
        ('c','13','carol',NULL,true,false,NULL,now()-interval '3 days');
      INSERT INTO leaderboard_snapshots(user_id,period,captured_on,rank,score_v2,tier,streak,commits,prs,reviews,active_days) VALUES
        ('a','all',current_date-1,2,700,'platinum',4,300,20,3,100),
        ('a','all',current_date,1,800,'diamond',5,400,30,3,110),
        ('b','all',current_date,2,600,'gold',0,90000,1,0,90),
        ('b','week',current_date,1,990,'legend',0,5,1,0,1),
        -- Alice: a veteran with quiet numbers this month.
        ('a','month',current_date-1,1,990,'legend',0,9000,0,0,1),
        ('a','month',current_date,3,500,'gold',5,55,6,2,10),
        ('b','month',current_date,1,990,'legend',0,3030,1,0,30),
        -- Carol: GitHub search found commits but can't see active days.
        ('c','month',current_date,9,10,'bronze',0,5000,500,0,0);
      INSERT INTO user_progress(user_id,level) VALUES ('a',9), ('b',2);`);

    // Everything runs as the role the server uses.
    await db.exec("SET ROLE service_role");

    assert.deepEqual((await list({ sort: "score" })).rows.map((r) => r.login), ["Alice", "bot_ten%", "carol"]);
    assert.deepEqual((await list({ sort: "score", dir: "asc" })).rows.map((r) => r.login), ["bot_ten%", "Alice", "carol"]);
    assert.deepEqual((await list({ sort: "login", dir: "asc" })).rows.map((r) => r.id), ["a", "b", "c"]);
    assert.deepEqual((await list({ q: "%" })).rows.map((r) => r.id), ["b"], "search is literal");
    assert.deepEqual((await list({ tiers: ["diamond", "legend"] })).rows.map((r) => r.id), ["a"], "latest all-time standing only");
    assert.deepEqual((await list({ flagged: true })).rows.map((r) => r.flags), [["commit_rate"]]);
    assert.deepEqual((await list({ status: "opted_out" })).rows.map((r) => r.id), ["c"]);
    assert.deepEqual((await list({ countries: ["IN"], score_min: 800, score_max: 800 })).rows.map((r) => r.id), ["a"]);
    const second = await list({ sort: "login", dir: "asc", limit: 1, offset: 1 });
    assert.equal(second.total, 3);
    assert.deepEqual(second.rows.map((r) => r.id), ["b"]);
    assert.ok((await list({})).rows.every((row) => !("email" in row) && !Object.values(row).includes("alice@example.com")), "emails must never leave the database");

    const [alice, bot, carol] = (await list({ sort: "login", dir: "asc" })).rows;
    assert.deepEqual(
      [alice.commits, alice.active_days, alice.commits_30d, alice.active_days_30d, alice.commits_per_day, alice.flags],
      [400, 110, 55, 10, 5, []],
      "totals are all-time, the rate is from the newest month board"
    );
    assert.deepEqual([bot.commits_per_day, bot.flags], [101, ["commit_rate"]]);
    assert.deepEqual(
      [carol.commits_30d, carol.commits_per_day, carol.flags, carol.commits],
      [5000, null, [], null],
      "no active days: no rate and no flags"
    );

    // Each flag at its limit and one over it.
    for (const [commits, prs, reviews, days, expected] of [
      [100, 0, 1, 1, []],
      [101, 0, 1, 1, ["commit_rate"]],
      [3000, 0, 1, 30, []],
      [3001, 0, 1, 30, ["commit_rate"]],
      [0, 20, 0, 1, []],
      [0, 21, 0, 1, ["pr_rate"]],
      [300, 0, 0, 6, []],
      [301, 0, 0, 6, ["burst"]],
      [301, 0, 0, 7, []],
      [301, 0, 1, 6, []],
      [5000, 500, 0, 0, []],
      [5000, 500, 0, null, []],
      [null, null, null, null, []],
      [700, 200, 0, 6, ["commit_rate", "pr_rate", "burst"]],
    ])
      assert.deepEqual(
        (await one("SELECT admin_player_flags($1,$2,$3,$4) AS r", [commits, prs, reviews, days])).r,
        expected,
        `flags for ${commits} commits, ${prs} PRs, ${reviews} reviews, ${days} days`
      );

    // Every filter, at its edge.
    const day = (ago) => new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    await db.exec(`UPDATE users SET is_sponsor=true WHERE id='c';
      UPDATE users SET created_at='${day(3)}T23:59:59Z' WHERE id='c';`);
    for (const [filters, expected] of [
      [{ joined_from: day(3) }, ["a", "c"]],
      [{ joined_from: day(2) }, ["a"]],
      [{ joined_to: day(3) }, ["b", "c"]],
      [{ joined_to: day(4) }, ["b"]],
      [{ score_min: 801 }, []],
      [{ score_max: 600 }, ["b"]],
      [{ commits_min: 401 }, ["b"]],
      [{ commits_max: 400 }, ["a"]],
      [{ streak_min: 5 }, ["a"]],
      [{ streak_max: 4 }, ["b"]],
      [{ rank_max: 1 }, ["a"]],
      [{ rank_max: 2 }, ["a", "b"]],
      [{ sponsor: true }, ["c"]],
      [{ sponsor: false, flagged: false }, ["a", "b", "c"]],
      [{ status: "listed" }, ["a", "b"]],
      [{ q: "ALI" }, ["a"]],
      [{ source: "x" }, []],
    ])
      assert.deepEqual(await ids({ ...filters, sort: "login", dir: "asc" }), expected, JSON.stringify(filters));
    // Every sort, both ways. Players without a value come last.
    for (const [sort, desc, asc] of [
      ["joined", "acb", "bca"],
      ["login", "cba", "abc"],
      ["rank", "bac", "abc"],
      ["score", "abc", "bac"],
      ["streak", "abc", "bac"],
      ["commits", "bac", "abc"],
      ["prs", "abc", "bac"],
      ["rate", "bac", "abc"],
      ["reviews", "abc", "bac"],
      ["level", "abc", "bac"],
    ]) {
      assert.equal((await ids({ sort })).join(""), desc, `${sort}, down`);
      assert.equal((await ids({ sort, dir: "asc" })).join(""), asc, `${sort}, up`);
    }

    // The tile and the chart count the same 30 days.
    await db.exec(`INSERT INTO users(id,github_id,github_login,created_at) VALUES
      ('t29','90','t29','${day(29)}T00:00:00Z'), ('t30','91','t30','${day(30)}T23:59:59Z'),
      ('t8','92','t8',now()-interval '8 days'), ('t13','93','t13',now()-interval '13 days 23 hours'),
      ('t15','94','t15',now()-interval '14 days 1 hour'), ('h5','95','h5',now()-interval '5 hours'),
      ('t59','96','t59','${day(59)}T00:00:00Z'), ('t60','97','t60','${day(60)}T23:59:59Z')`);
    const busy = (await one("SELECT admin_overview() AS r")).r;
    const sum = (rows) => rows.reduce((total, row) => total + row.count, 0);
    assert.deepEqual([busy.new_7, busy.previous_7, busy.new_30, busy.previous_30], [3, 2, 7, 3]);
    assert.equal(sum(busy.signups), busy.new_30);
    assert.equal(busy.signups_24h.length, 24);
    assert.equal(sum(busy.signups_24h), 2);
    assert.equal(busy.signups_24h[18].count, 1, "five hours ago");
    assert.equal(busy.signups_24h[23].count, 1, "the running hour comes last");
    await db.exec("DELETE FROM users WHERE github_id LIKE '9_'");

    // A job succeeded only when it let go of its lease with no work left.
    const claim = (name) => db.query("SELECT claim_cron_job($1, gen_random_uuid())", [name]);
    const finish = (name, cursor) =>
      db.query("UPDATE cron_jobs SET cursor=$2, lease_token=NULL, lease_until=NULL, updated_at=now() WHERE name=$1", [name, cursor]);
    await claim("gamification");
    await claim("goals-sync");
    assert.equal((await jobs()).gamification.succeeded_at, null, "starting is not succeeding");
    await finish("gamification", "page-2");
    assert.equal((await jobs()).gamification.succeeded_at, null, "work is left");
    await claim("gamification");
    await finish("gamification", null);
    await finish("goals-sync", null);
    await db.exec("UPDATE cron_jobs SET last_success_at='2027-01-01T00:00:00Z'");
    await claim("gamification");
    const after = await jobs();
    assert.equal(new Date(after.gamification.succeeded_at).toISOString(), "2027-01-01T00:00:00.000Z", "a new run keeps the last success");
    assert.equal(after.gamification.running, true);
    assert.equal(after.gamification.saved_on, (await one("SELECT current_date::text AS d")).d);
    assert.equal(after["goals-sync"].saved_on, null);
    await finish("gamification", null);
    assert.ok(Date.parse((await jobs()).gamification.succeeded_at) > Date.parse("2027-01-01T00:00:01Z"));

    const overview = (await one("SELECT admin_overview() AS r")).r;
    assert.equal(overview.players, 3);
    assert.equal(overview.new_7, 2);
    assert.equal(overview.listed, 2);
    assert.equal(overview.flagged, 1);
    assert.equal(overview.signups.length, 30);

    // Hidden: off the boards, and nothing the player saves puts them back.
    assert.equal((await hide("b")).r.changed, true);
    assert.equal((await hide("b")).r.changed, false, "hiding twice changes nothing");
    await db.exec("UPDATE users SET leaderboard_opt_in=true WHERE id='b'");
    assert.equal((await player("b")).listed, false, "a hidden player must not opt back in");
    assert.deepEqual((await list({ status: "hidden" })).rows.map((r) => r.rank), [null]);
    assert.equal((await one("SELECT admin_get_player('b') AS r")).r.block.reason, "Automated commits");

    // Restored: back to what the player had chosen.
    assert.equal((await restore("b")).r.listed, true);
    assert.equal((await player("b")).listed, true);
    await hide("c");
    assert.equal((await restore("c")).r.listed, false);
    assert.equal((await player("c")).listed, false, "restoring must not list someone who opted out");
    assert.equal((await restore("c")).r.changed, false);
    assert.equal((await hide("nobody")).r, null);

    // Opting out while hidden is the player's own choice: restoring keeps it.
    await hide("b");
    await db.exec("UPDATE leaderboard_blocks SET was_opted_in=false WHERE github_id='12'");
    assert.equal((await restore("b")).r.listed, false);
    assert.equal((await player("b")).listed, false);
    await db.exec("UPDATE users SET leaderboard_opt_in=true WHERE id='b'");
    assert.equal((await player("b")).listed, true, "and they can join again later");

    // A rejected hide leaves no trace, and the log can't be rewritten.
    await assert.rejects(db.query("SELECT admin_hide_player('a','no','1','boss')"), /check constraint/);
    assert.equal((await player("a")).listed, true);
    const log = (await one("SELECT admin_list_actions(50,0,NULL) AS r")).r;
    assert.equal(log.total, 6);
    assert.equal((await one("SELECT admin_list_actions(50,0,'hide') AS r")).r.total, 3);
    await assert.rejects(db.exec("DELETE FROM admin_actions"), /permission denied/);
    await assert.rejects(db.exec("UPDATE admin_actions SET reason='x'"), /permission denied/);

    await db.exec("RESET ROLE");
    const { rows: open } = await db.query(
      `SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'admin\\_%'
       AND (has_function_privilege('anon', oid, 'EXECUTE') OR has_function_privilege('authenticated', oid, 'EXECUTE'))`
    );
    assert.deepEqual(open, [], "browser roles must not run admin functions");

    // Deleting the account and signing up again doesn't lift the block.
    await hide("b");
    await db.query("SELECT delete_app_user('b','12')");
    await db.exec(`SET ROLE service_role;
      INSERT INTO users(id,github_id,github_login,is_public,leaderboard_opt_in) VALUES ('b2','12','bot_back',true,true)`);
    assert.equal((await player("b2")).listed, false, "a new row can't start listed");
    await db.exec("UPDATE users SET is_public=true, leaderboard_opt_in=true WHERE id='b2'");
    assert.equal((await player("b2")).listed, false, "enrolment can't list them either");
    const back = (await one("SELECT admin_get_player('b2') AS r")).r;
    assert.equal(back.status, "hidden");
    assert.equal(back.block.reason, "Automated commits");
    assert.equal(back.actions.length, 5, "history follows the GitHub account");
    assert.ok(back.actions.every((a) => a.target_github_id === "12"));
    assert.equal((await hide("b2")).r.changed, false);
    assert.equal((await restore("b2")).r.listed, true);
    assert.equal((await player("b2")).listed, true);
    await db.exec("RESET ROLE");
    console.log(
      "Admin panel checks passed: filters, hiding holds, restore keeps the player's choice, append-only log, no browser access."
    );
  } finally {
    await db.close();
  }
}

async function checkAdminInsights() {
  const db = await createTestDatabase();
  const call = async (sql, args = []) =>
    (await db.query(`SELECT ${sql} AS r`, args)).rows[0].r;
  const ids = async (filters) =>
    (await call("admin_list_players($1)", [JSON.stringify(filters)])).rows
      .map((row) => row.id)
      .sort()
      .join();
  const places = (query) => call("admin_places($1)", [JSON.stringify(query)]);
  const insights = (query) => call("admin_insights($1)", [JSON.stringify(query)]);
  const moderate = (action, players) =>
    call("admin_moderate_players($1,$2,'Same reason','1','boss')", [action, players]);
  const review = (id, checked, seen = ["commit_rate", "pr_rate", "burst"]) =>
    call("admin_review_player($1,$2,$3,'Looks real','1','boss')", [id, checked, seen]);
  const count = (table) => call(`(SELECT count(*)::int FROM ${table})`);
  try {
    await applySchema(db);
    await db.exec(`INSERT INTO users(id,github_id,github_login,is_public,leaderboard_opt_in,country,region,city,college,created_at) VALUES
        ('a','11','ann',true,true,'IN','Gujarat','Surat','Nirma University',now()),
        ('b','12','bob',true,true,'IN','gujarat','Ahmedabad','nirma  university',now()-interval '40 days'),
        ('c','13','cat',true,false,'US','Georgia','Atlanta',NULL,now()-interval '3 days'),
        ('d','14','dan',false,false,NULL,NULL,NULL,NULL,now()-interval '400 days'),
        ('e','15','eve',true,true,'IN','Gujarat','Surat','Nirma University',now()-interval '40 days');
      INSERT INTO user_progress(user_id,level) VALUES ('a',9);
      INSERT INTO leaderboard_snapshots(user_id,period,captured_on,rank,score_v2,tier,streak,commits,prs,reviews,active_days) VALUES
        ('a','all',current_date-1,1,790,'diamond',3,400,30,3,100),
        ('a','all',current_date,1,1000,'legend',4,420,30,3,100),
        ('b','all',current_date,2,600,'gold',0,90000,1,0,90),
        ('a','month',current_date,2,700,'platinum',4,55,6,2,10),
        ('b','month',current_date,1,990,'legend',0,3030,1,0,30);`);
    await db.exec("SET ROLE service_role");

    for (const [filters, expected] of [
      [{ countries: ["IN", "US"] }, "a,b,c,e"],
      [{ countries: [] }, ""],
      [{ region: "GUJARAT" }, "a,b,e"],
      [{ countries: ["IN"], city: "surat" }, "a,e"],
      [{ college: "nirma university" }, "a,b,e"],
      [{ place: "set" }, "a,b,c,e"],
      [{ place: "none" }, "d"],
      [{ place: "college" }, "a,b,e"],
      [{ prs_min: 2 }, "a"],
      [{ reviews_max: 0 }, "b"],
      [{ active_min: 90, active_max: 99 }, "b"],
      [{ rate_min: 6 }, "b"], // of the last 30 days
      [{ rate_max: 5 }, "a"],
      [{ level_min: 9 }, "a"],
      [{ rank_max: 1 }, "a"],
      [{ login: "ANN" }, "a"],
      [{ login: "an" }, ""], // only the whole name
      [{ region: "(none)" }, "d"],
      [{ region: "(none)", countries: ["IN"] }, ""],
    ])
      assert.equal(await ids(filters), expected, JSON.stringify(filters));

    // One college in three spellings, named as most of its players type it.
    const colleges = await places({ kind: "college" });
    assert.equal(colleges.total, 1);
    assert.deepEqual(
      { ...colleges.rows[0], top: colleges.rows[0].top.login },
      { key: "nirma university", country: null, region: null, name: "Nirma University", players: 3, listed: 3, new_30: 1, previous_30: 2, average_score: 800, top: "ann" }
    );
    const states = await places({ kind: "region", sort: "name", dir: "asc" });
    assert.deepEqual(states.rows.map((r) => [r.name, r.country, r.players]), [["Georgia", "US", 1], ["Gujarat", "IN", 3]]);
    assert.deepEqual((await places({ kind: "city", country: "IN" })).rows.map((r) => [r.name, r.players]), [["Surat", 2], ["Ahmedabad", 1]]);
    assert.equal((await places({ kind: "country", q: "u" })).rows[0].name, "US");
    // A college row says which country it was counted in.
    await db.exec("UPDATE users SET college='Nirma University' WHERE id='c'");
    assert.deepEqual((await places({ kind: "college" })).rows.map((r) => [r.country, r.players]), [[null, 4]]);
    assert.deepEqual((await places({ kind: "college", country: "US" })).rows.map((r) => [r.country, r.players]), [["US", 1]]);
    await db.exec("UPDATE users SET college=NULL WHERE id='c'");
    const options = await call("admin_place_options()");
    assert.deepEqual(options.colleges, [{ key: "nirma university", name: "Nirma University", players: 3 }]);
    assert.deepEqual(options.regions.map((r) => r.region), ["Gujarat", "Georgia"]);

    const all = await insights({ days: 30 });
    assert.equal(all.players, 5);
    assert.equal(all.signups, 2);
    assert.equal(all.previous_signups, 2);
    assert.equal(all.growth.length, 30);
    assert.deepEqual(all.growth.at(-1), { ...all.growth.at(-1), signups: 1, total: 5 });
    assert.equal(all.growth[0].total, 3);
    assert.deepEqual(all.board.map((d) => [d.listed, d.streaking, d.diamond, d.legend]), [[1, 1, 1, 0], [2, 1, 0, 1]]);
    assert.deepEqual(all.scores.map((s) => s.count), [0, 0, 0, 0, 0, 0, 1, 0, 0, 1], "a score of 1000 is in the last bar");
    assert.deepEqual(all.steps, { public: 4, listed: 3, place: 4, college: 3 });
    assert.deepEqual(all.states, [{ key: "gujarat", name: "Gujarat", players: 3 }]);
    assert.equal((await insights({ days: 365, countries: ["US"] })).players, 1);

    // History counts back from the newest saved day, not from today.
    const board = async (query) =>
      (await insights(query)).board.map((d) => [Math.round((Date.parse(all.growth.at(-1).day) - Date.parse(d.day)) / 86_400_000), d.listed]);
    assert.deepEqual(await board({ days: 30, step: 3 }), [[0, 2]]);
    assert.deepEqual(await board({ days: 30, countries: ["US"] }), [[1, 0], [0, 0]], "saved, with nobody from there");
    await db.exec(`UPDATE leaderboard_snapshots SET captured_on=captured_on-2 WHERE period='all';
      INSERT INTO leaderboard_snapshots(user_id,period,captured_on,rank,score_v2,tier,commits,prs,reviews,active_days)
        SELECT 'e','all',current_date-n,1,500,'silver',1,1,1,1 FROM unnest(ARRAY[9,10,23,30]) n;`);
    assert.deepEqual(await board({ days: 365, step: 7 }), [[30, 1], [23, 1], [9, 1], [2, 2]], "a day that wasn't saved is missing");
    assert.deepEqual(await board({ days: 30 }), [[23, 1], [10, 1], [9, 1], [3, 1], [2, 2]], "nothing from before the period");
    await db.exec(`DELETE FROM leaderboard_snapshots WHERE user_id='e';
      UPDATE leaderboard_snapshots SET captured_on=captured_on+2 WHERE period='all';`);

    // Off the board since: their last 30-day row says nothing about now.
    await db.exec("UPDATE leaderboard_snapshots SET captured_on=captured_on-3 WHERE user_id='b' AND period='month'");
    assert.equal(await ids({ flagged: true }), "");
    await db.exec("UPDATE leaderboard_snapshots SET captured_on=captured_on+1 WHERE user_id='b' AND period='month'");
    assert.equal(await ids({ flagged: true }), "b");
    await db.exec("UPDATE leaderboard_snapshots SET captured_on=captured_on+2 WHERE user_id='b' AND period='month'");

    // Checked players leave the list until their last 30 days get worse.
    const unchecked = { flagged: true, checked: false };
    const month = (values) =>
      db.exec(`UPDATE leaderboard_snapshots SET ${values} WHERE user_id='b' AND period='month'`);
    assert.equal(await ids(unchecked), "b");
    assert.equal((await call("admin_overview()")).flagged, 1);
    assert.equal((await review("a", true)).changed, false, "nothing to check without a flag");
    for (const seen of [["pr_rate", "burst"], [], null])
      assert.equal((await review("b", true, seen)).changed, false, "a flag the admin didn't see");
    assert.equal(await count("admin_reviews"), 0);
    assert.equal((await review("b", true, ["commit_rate"])).changed, true);
    assert.equal((await review("b", true)).changed, false);
    assert.equal(await ids(unchecked), "");
    assert.equal(await ids({ checked: true }), "b");
    assert.equal((await call("admin_overview()")).flagged, 0);
    const marked = await call("admin_get_player('b')");
    assert.deepEqual([marked.checked, marked.review.note, marked.actions[0].action, marked.actions[0].target_github_id], [true, "Looks real", "review", "12"]);
    for (const [values, listed, why] of [
      ["commits=4545", "", "half as many again is still fine"],
      ["commits=4546", "b", "more than that is not"],
      ["commits=909, active_days=6, reviews=1", "", "the same rate on fewer days"],
      ["commits=910, active_days=6, reviews=1", "b", "a higher rate on fewer commits"],
      ["commits=909, active_days=6, reviews=0", "b", "a new kind of flag"],
      ["commits=3030, active_days=30, prs=600", "", "pull requests without a flag"],
      ["prs=601", "b", "flagged for pull requests too"],
    ]) {
      await month(values);
      assert.equal(await ids(unchecked), listed, why);
    }
    await db.exec("UPDATE leaderboard_snapshots SET commits=900000, prs=90000 WHERE user_id='b' AND period='all'");
    await review("b", true);
    assert.equal(await ids(unchecked), "", "checked again, and all-time totals don't count");
    await month("prs=901");
    assert.equal(await ids(unchecked), "");
    await month("prs=902");
    assert.equal(await ids(unchecked), "b");
    await month("commits=30");
    await review("b", true);
    await month("commits=3000");
    assert.equal(await ids(unchecked), "", "only the rate behind a flag counts");
    await month("active_days=0");
    assert.equal(await ids({ flagged: true }), "", "no active days, no flag");

    // A burst is about the commits, whatever the rate.
    await month("commits=400, prs=1, reviews=0, active_days=5");
    await review("b", true);
    await month("commits=600, active_days=6");
    assert.equal(await ids(unchecked), "");
    await month("commits=601, active_days=6");
    assert.equal(await ids(unchecked), "b", "a rate of 100 isn't flagged, the commits are");

    // A mark lasts 30 days, and can be given again.
    await month("commits=3030, active_days=30");
    await review("b", true);
    const age = (time) => db.query("UPDATE admin_reviews SET created_at = now() - $1::interval", [time]);
    await age("29 days 23 hours");
    assert.equal(await ids(unchecked), "");
    await age("30 days");
    assert.equal(await ids(unchecked), "b");
    assert.equal((await call("admin_get_player('b')")).review.note, "Looks real", "the old note stays readable");
    assert.equal((await review("b", true)).changed, true);
    assert.equal(await ids(unchecked), "");
    assert.equal((await review("b", false, null)).changed, true);
    assert.equal((await review("b", false)).changed, false);
    assert.equal(await ids(unchecked), "b");
    assert.equal(await review("nobody", true), null);

    // Several at once: all of them or none.
    const logged = await count("admin_actions");
    await assert.rejects(moderate("hide", ["a", "b", "nobody"]), /No such player/);
    await assert.rejects(moderate("hide", []), /1 to 50/);
    await assert.rejects(moderate("delete", ["a"]), /Unknown action/);
    assert.equal(await count("leaderboard_blocks"), 0);
    assert.equal(await count("admin_actions"), logged);
    assert.deepEqual((await moderate("hide", ["b", "a", "b"])).map((r) => [r.id, r.changed]), [["a", true], ["b", true]]);
    assert.equal(await ids({ status: "hidden" }), "a,b");
    assert.equal(await count("admin_actions"), logged + 2);
    assert.deepEqual((await moderate("restore", ["a", "e"])).map((r) => r.changed), [true, false]);
    // The same rules as for one player: a choice made while hidden is kept, and
    // the block stays when the account goes.
    await moderate("hide", ["a", "e"]);
    await db.exec("UPDATE leaderboard_blocks SET was_opted_in=false WHERE github_id='15'");
    await db.query("SELECT delete_app_user('a','11')");
    await db.exec("INSERT INTO users(id,github_id,github_login,is_public,leaderboard_opt_in) VALUES ('a2','11','ann',true,true)");
    assert.equal(await ids({ status: "hidden" }), "a2,b,e");
    assert.deepEqual((await moderate("restore", ["a2", "e"])).map((r) => [r.id, r.listed]), [["a2", true], ["e", false]]);

    assert.equal(await call("admin_save_view('India','country=IN','1','boss')"), true);
    assert.equal(await call("admin_save_view('INDIA','country=US','1','boss')"), false, "names are unique");
    const [view] = await call("admin_list_views()");
    assert.equal(view.query, "country=IN");
    assert.equal(await call("admin_delete_view($1,'1','boss')", [view.id]), true);
    assert.equal(await call("admin_delete_view($1,'1','boss')", [view.id]), false);

    await db.exec("RESET ROLE");
    await review("b", true);
    assert.equal(await count("admin_reviews"), 1);
    await db.query("SELECT delete_app_user('b','12')");
    assert.equal(await count("admin_reviews"), 0, "a mark goes with the account");
    console.log(
      "Admin insights checks passed: place filters, one row per place, graphs, review marks, all-or-nothing bulk changes, saved views."
    );
  } finally {
    await db.close();
  }
}

async function checkGrowth() {
  const db = await createTestDatabase();
  const one = async (sql, args = []) => (await db.query(sql, args)).rows[0];
  const growth = async (days) => (await one("SELECT admin_growth($1) AS r", [days])).r;
  const record = async (id, p) =>
    (await one("SELECT record_signup_source($1,$2) AS r", [id, JSON.stringify(p)])).r;
  const open = async (code, count) =>
    (await one("SELECT open_campaign_link($1,$2) AS r", [code, count])).r;
  const create = async (link) =>
    (await one("SELECT admin_create_link($1,'1','boss') AS r", [JSON.stringify(link)])).r;
  const archive = async (code, archived) =>
    (await one("SELECT admin_archive_link($1,$2,'1','boss') AS r", [code, archived])).r;
  const actions = async (action) =>
    (await one("SELECT admin_list_actions(50,0,$1) AS r", [action])).r;
  const source = (id) => one("SELECT * FROM signup_sources WHERE user_id=$1", [id]);
  const count = async (table) => (await one(`SELECT count(*)::int AS n FROM ${table}`)).n;
  const { today, monday } = await one(`SELECT (now() AT TIME ZONE 'UTC')::date::text AS today,
    date_trunc('week', now() AT TIME ZONE 'UTC')::date::text AS monday`);
  const shift = (from, days) =>
    new Date(Date.parse(from) + days * 86_400_000).toISOString().slice(0, 10);
  const ago = (days) => shift(today, -days);
  const week = (days) => shift(monday, days);
  const join = (id, day, more = {}) => {
    const row = { id, github_id: `gh-${id}`, github_login: id, created_at: `${day}T20:00:00Z`,
      is_public: true, leaderboard_opt_in: true, ...more };
    return db.query(
      `INSERT INTO users(${Object.keys(row)}) VALUES (${Object.keys(row).map((_, i) => `$${i + 1}`)})`,
      Object.values(row)
    );
  };
  const visit = (id, ...days) =>
    db.query("INSERT INTO user_activity_days(user_id,day) SELECT $1, unnest($2::date[])", [id, days]);
  const goal = (id, at) =>
    db.query("INSERT INTO goals(user_id,title,target,created_at) VALUES ($1,'g',1,$2)", [id, at]);
  try {
    await applySchema(db);
    // Every day is a UTC day, whatever the session's time zone.
    await db.exec("SET TIME ZONE 'Asia/Kolkata'; SET ROLE service_role;");

    const empty = await growth(30);
    assert.deepEqual(
      [empty.signups, empty.tracking_since, empty.active_since, empty.sources, empty.members, empty.active, empty.members_total],
      [0, null, null, [], [], [], 0]
    );
    assert.deepEqual(empty.digest, { reachable: 0, no_email: 0, off: 0, got_one_7d: 0, overdue: 0, last_sent_at: null });
    assert.equal(empty.weeks.length, 12);
    assert.ok(empty.weeks.every((w) => w.joined === 0 && w.back_week_2 === null));
    assert.equal(empty.features.length, 9);

    // Links.
    const link = { code: "woc-group", name: "Winter of Code", destination: "/wrapped?year=2026",
      source: "whatsapp", medium: "community", campaign: "woc", note: null };
    const created = await create(link);
    assert.equal(created.ok, true);
    const { created_at, ...saved } = created.link;
    assert.ok(created_at);
    assert.deepEqual(saved, { ...link, created_by_login: "boss", archived_at: null, clicks: 0,
      clicks_7d: 0, last_click_on: null, signups: 0, could_return: 0, came_back: 0 });
    assert.deepEqual(await create({ ...link, destination: "/" }), { ok: false, reason: "taken" });
    for (const wrong of [
      { code: "no" }, { code: "Upper" }, { code: "a b c" }, { name: "" },
      { destination: "//evil.example" }, { destination: "https://evil.example" },
      { destination: "/\\evil.example" }, { destination: "/a b" }, { destination: "/go/other" },
      { destination: "/api" }, { source: "What's up" }, { medium: null }, { campaign: "" },
      { note: "x".repeat(201) },
    ])
      await assert.rejects(create({ ...link, code: "other", ...wrong }), /violates/, JSON.stringify(wrong));
    assert.equal((await actions("link_create")).total, 1, "a refused link is not logged");
    assert.equal((await actions("link_create")).rows[0].reason, "/go/woc-group to /wrapped?year=2026");

    const target = { destination: "/wrapped?year=2026", source: "whatsapp", medium: "community", campaign: "woc" };
    assert.deepEqual(await open("woc-group", false), target);
    assert.equal(await count("campaign_clicks"), 0, "a preview is not a click");
    await open("woc-group", true);
    await open("woc-group", true);
    assert.equal(await open("unknown", true), null);
    await db.query("INSERT INTO campaign_clicks VALUES ('woc-group',$1,5), ('woc-group',$2,10)", [ago(6), ago(7)]);
    const links = async () => (await one("SELECT admin_list_links() AS r")).r;
    assert.deepEqual(
      (await links()).map((l) => [l.code, l.clicks, l.clicks_7d, l.last_click_on]),
      [["woc-group", 17, 7, today]]
    );
    assert.ok((await archive("woc-group", true)).archived_at);
    await archive("woc-group", true);
    assert.deepEqual(await open("woc-group", true), target, "an archived link still works");
    assert.equal((await links())[0].clicks, 17, "but is not counted");
    await create({ ...link, code: "newer" });
    assert.deepEqual((await links()).map((l) => l.code), ["newer", "woc-group"], "archived links come last");
    assert.equal((await archive("woc-group", false)).archived_at, null);
    assert.equal(await archive("unknown", true), null);
    assert.deepEqual([(await actions("link_archive")).total, (await actions("link_restore")).total], [1, 1]);

    // Where a new account came from.
    await db.exec(`INSERT INTO users(id,github_id,github_login,created_at,updated_at) VALUES
      ('host','h','Host',now()-interval '90 days',now()), ('ghost','g','host',now()-interval '95 days',now()-interval '60 days'),
      ('new','n','newbie',now()-interval '9 minutes',now()), ('late','l','late',now()-interval '11 minutes',now()),
      ('plain','p','plain',now(),now()), ('bad','x','bad',now(),now())`);
    const touch = { source: "WhatsApp", medium: "community", campaign: "woc", content: "woc-group",
      referrer_host: null, landing: "u", via_login: "HOST" };
    assert.equal(await record("new", touch), true);
    const { created_at: _, ...row } = await source("new");
    assert.deepEqual(row, { user_id: "new", source: "whatsapp", medium: "community", campaign: "woc",
      link_code: "woc-group", referrer_host: null, landing: "u", via_user_id: "host" });
    assert.equal(await record("new", { source: "linkedin" }), false, "the first write wins");
    assert.equal((await source("new")).source, "whatsapp");
    assert.equal(await record("late", touch), false, "only accounts under ten minutes old");
    assert.equal(await record("nobody", touch), false);
    assert.equal(await record("plain", {}), true, "nothing known is recorded as unknown");
    assert.equal((await source("plain")).source, null);
    assert.equal(
      await record("bad", { source: "<script>", medium: "x".repeat(41), campaign: "a\nb", content: "nope",
        referrer_host: "evil.example/path", landing: "../x", via_login: "Bad" }),
      true
    );
    assert.deepEqual(Object.values(await source("bad")).slice(1, 8), Array(7).fill(null), "junk and the person themselves are dropped");
    const came = (await one("SELECT admin_list_players($1) AS r", [JSON.stringify({ source: "whatsapp" })])).r;
    assert.deepEqual(came.rows.map((r) => [r.id, r.source, r.campaign, r.via_login]), [["new", "whatsapp", "woc", "Host"]]);
    assert.equal(came.total, 1);
    const both = async (p) => (await one("SELECT admin_list_players($1) AS r", [JSON.stringify(p)])).r.total;
    assert.deepEqual([await both({ source: "whatsapp", place: "none" }), await both({ source: "whatsapp", place: "set" })], [1, 0]);
    assert.deepEqual(came.sources, ["whatsapp"]);
    const detail = (await one("SELECT admin_get_player('new') AS r")).r;
    assert.deepEqual([detail.source, detail.via_login, detail.block], ["whatsapp", "Host", null]);
    await db.query("SELECT delete_app_user('host','h')");
    assert.equal((await source("new")).via_user_id, null, "a member who left is forgotten");
    assert.equal((await source("new")).source, "whatsapp");
    await db.query("SELECT delete_app_user('new','n')");
    assert.equal(await source("new"), undefined, "the source goes with the account");

    // Deletions leave two dates and nothing else.
    assert.equal((await one("SELECT delete_app_user('bad','wrong') AS r")).r, false);
    const { rows: deletions } = await db.query(
      "SELECT joined_on::text, deleted_on::text FROM account_deletions ORDER BY id"
    );
    assert.deepEqual(deletions, [{ joined_on: ago(90), deleted_on: today }, { joined_on: deletions[1].joined_on, deleted_on: today }]);
    assert.deepEqual(Object.keys(await one("SELECT * FROM account_deletions LIMIT 1")), ["id", "joined_on", "deleted_on"]);

    // Active days: one a day, and nothing older than 400 days, whoever's it is.
    await visit("ghost", ago(400), ago(401));
    for (const id of ["plain", "plain", "nobody"]) await db.query("SELECT record_activity_day($1)", [id]);
    assert.deepEqual(
      (await db.query("SELECT user_id, day::text FROM user_activity_days ORDER BY day")).rows,
      [{ user_id: "ghost", day: ago(400) }, { user_id: "plain", day: today }]
    );
    await db.query("SELECT delete_app_user('plain','p')");
    assert.equal(await count("user_activity_days"), 1, "visits go with the account");

    // Applying the migrations again keeps the data.
    await db.exec("RESET ROLE");
    for (const { name, sql } of laterMigrations().filter((m) => m.name >= "20270102")) await db.exec(sql);
    await db.exec("SET ROLE service_role");
    assert.equal((await links()).length, 2);
    assert.deepEqual((await one("SELECT admin_list_players('{}') AS r")).r.sources, []);

    // The numbers, counted by hand. Visits are recorded since 40 days ago.
    await db.exec("RESET ROLE; DELETE FROM users; DELETE FROM account_deletions; SET ROLE service_role;");
    const mail = (id) => ({ email: `${id}@example.com` });
    const sent = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
    await join("m", ago(100), { country: "IN", pinned_repos: ["a/b"], discord_webhook_url: "x" });
    await join("a", ago(29), { ...mail("a"), country: "IN", last_digest_sent_at: sent(2) });
    await join("b", ago(20), { ...mail("b"), country: "US" }); // never got one: overdue
    await join("c", ago(7), { ...mail("c"), country: "IN" }); // too new to be overdue
    await join("d", ago(6), { webhook_url: "x" }); // the weekly one, in Settings
    await join("e", ago(10), { ...mail("e"), last_digest_sent_at: sent(9) }); // overdue
    await join("f", ago(5));
    await join("g", ago(30), { ...mail("g"), last_digest_sent_at: sent(9) }); // an idle week
    await join("h", ago(50), { ...mail("h"), weekly_digest_opt_in: false });
    await db.query(
      `INSERT INTO leaderboard_snapshots(user_id,period,captured_on,rank,score_v2,tier,commits) VALUES
       ('g','week',$1,1,1,'bronze',0), ('g','week',$2,1,1,'bronze',50), ('b','week',$1,2,1,'bronze',1)`,
      [today, ago(1)]
    );
    await db.exec(`INSERT INTO signup_sources(user_id,source,campaign,link_code,via_user_id,created_at) VALUES
      ('a','whatsapp','woc','woc-group',NULL,'2026-12-01T00:00:00Z'), ('b','whatsapp','woc','woc-group','m',now()),
      ('c','whatsapp','woc',NULL,NULL,now()), ('d','whatsapp','woc','woc-group',NULL,now()),
      ('f','linkedin',NULL,NULL,'m',now()), ('g','whatsapp','woc',NULL,'a',now())`);
    await visit("m", ago(40));
    await visit("a", ago(22)); // day 7 after joining
    await visit("b", ago(14)); // day 6
    await visit("h", ago(1)); // joined before visits were recorded
    await goal("a", sent(1));
    await goal("a", sent(1));
    await goal("h", sent(1));
    await db.query("INSERT INTO account_deletions(joined_on,deleted_on) VALUES (NULL,$1), (NULL,$2)", [ago(29), ago(30)]);

    const month = await growth(30);
    assert.deepEqual([month.days, month.signups, month.known_source, month.deleted_in_period], [30, 6, 5, 1]);
    assert.deepEqual(month.sources, [
      { source: "whatsapp", campaign: "woc", signups: 4, set_goal: 1, could_return: 3, came_back: 1 },
      { source: "linkedin", campaign: null, signups: 1, set_goal: 0, could_return: 0, came_back: 0 },
      { source: null, campaign: null, signups: 1, set_goal: 0, could_return: 1, came_back: 0 },
    ]);
    assert.deepEqual(month.members, [{ id: "m", login: "m", github_id: "gh-m", signups: 2 }]);
    assert.equal(Date.parse(month.tracking_since), Date.parse("2026-12-01T00:00:00Z"));
    assert.equal(month.active_since, ago(40));
    const { last_sent_at, ...digest } = month.digest;
    assert.deepEqual(digest, { reachable: 5, no_email: 3, off: 1, got_one_7d: 1, overdue: 2 });
    assert.ok(Math.abs(Date.parse(last_sent_at) - Date.now() + 2 * 86_400_000) < 60_000);
    assert.equal(month.members_total, 9);
    assert.deepEqual(month.features.filter((f) => f.users > 0), [
      { name: "goals", users: 2 }, { name: "discord", users: 1 }, { name: "pinned_repos", users: 1 }, { name: "webhooks", users: 1 },
    ]);
    const quarter = await growth(90);
    assert.deepEqual([quarter.signups, quarter.known_source, quarter.deleted_in_period], [8, 6, 2]);
    assert.deepEqual(quarter.sources.map((s) => [s.source, s.signups, s.could_return, s.came_back]), [
      ["whatsapp", 5, 4, 1], [null, 2, 1, 0], ["linkedin", 1, 0, 0],
    ]);
    assert.deepEqual(quarter.members.map((m) => [m.login, m.signups]), [["m", 2], ["a", 1]]);
    assert.deepEqual([(await growth(7)).signups, (await growth(0)).days, (await growth(9999)).days, (await growth(null)).days], [2, 1, 365, 30]);
    const shared = (await links()).find((l) => l.code === "woc-group");
    assert.deepEqual([shared.signups, shared.could_return, shared.came_back], [3, 2, 1]);
    assert.ok(!JSON.stringify(quarter).includes("@example.com"), "emails must never leave the database");

    // Join weeks. Visits are recorded since the Monday four weeks back.
    await db.exec("RESET ROLE; DELETE FROM users; SET ROLE service_role;");
    await join("early", week(-35));
    await join("hidden", week(-35), { leaderboard_opt_in: false });
    await db.exec("INSERT INTO leaderboard_blocks VALUES ('gh-hidden','Automated','1',true)");
    await join("p1", week(-28));
    await join("p2", week(-22)); // the Sunday
    await join("p3", week(-24), { seen_onboarding: true });
    await join("p4", week(-25), { leaderboard_opt_in: false });
    await join("p6", week(-7));
    await visit("early", week(-28));
    await visit("p1", week(-28), week(-21)); // day 7
    await visit("p2", week(-9)); // day 13
    await visit("p3", week(-18), week(-10)); // days 6 and 14
    await goal("p3", `${week(-17)}T19:59:00Z`);
    await goal("p4", `${week(-18)}T20:01:00Z`);
    const weekly = await growth(7);
    const cohort = (day) => weekly.weeks.find((w) => w.week === day);
    const left = (day, n) => (day >= "2026-11-04" ? n : null);
    assert.deepEqual(weekly.weeks.map((w) => w.week), Array.from({ length: 12 }, (_, i) => week(7 * i - 77)));
    assert.deepEqual(cohort(week(-28)), { week: week(-28), joined: 4, toured: 1, goal_7d: 1, left_board: left(week(-28), 1), back_week_2: 2 });
    assert.deepEqual(cohort(week(-35)), { week: week(-35), joined: 2, toured: 0, goal_7d: 0, left_board: left(week(-35), 0), back_week_2: null }, "joined before visits were recorded");
    assert.equal(cohort(week(-21)).back_week_2, 0, "nobody joined, but it is measurable");
    assert.deepEqual([cohort(week(-7)).joined, cohort(week(-7)).back_week_2], [1, null], "not old enough");
    assert.equal(weekly.left_board_total, week(-25) >= "2026-11-04" ? 1 : 0);
    assert.equal(weekly.active[0].day, week(-22), "the first day with a full week behind it");
    assert.equal(weekly.active.at(-1).day, today);
    const active = (day) => weekly.active.find((a) => a.day === day).active_7d;
    assert.deepEqual([active(week(-22)), active(week(-21)), active(week(-18))], [2, 1, 2]);

    // No browser role can call or read any of it.
    await db.exec("RESET ROLE");
    const { rows: callable } = await db.query(
      `SELECT proname, has_function_privilege('service_role', oid, 'EXECUTE') AS server FROM pg_proc
       WHERE pronamespace='public'::regnamespace
         AND (proname LIKE 'admin\_%' OR proname IN ('record_signup_source','open_campaign_link','record_activity_day','delete_app_user'))
         AND NOT (has_function_privilege('anon', oid, 'EXECUTE') OR has_function_privilege('authenticated', oid, 'EXECUTE'))`
    );
    assert.equal(callable.length, 30);
    assert.ok(callable.every((f) => f.server));
    for (const role of ["anon", "authenticated"])
      for (const table of ["campaign_links", "campaign_clicks", "signup_sources", "user_activity_days", "account_deletions", "leaderboard_blocks", "admin_actions", "admin_reviews", "admin_views"])
        assert.equal(
          (await one("SELECT has_table_privilege($1,$2,'SELECT,INSERT,UPDATE,DELETE') AS r", [role, table])).r,
          false,
          `${role} must not touch ${table}`
        );
    console.log(
      "Growth checks passed: links and clicks, first known source, active days, deletions, exact growth numbers, no browser access."
    );
  } finally {
    await db.close();
  }
}

async function checkCvCache() {
  const db = await createTestDatabase();
  try {
    // Production state before the fix: the baseline's NOT VALID foreign key,
    // and rows written before it with the GitHub id as user_id.
    await db.exec(fs.readFileSync("supabase/schema.sql", "utf8"));
    const uid = "44444444-4444-4444-4444-444444444444";
    await db.exec(`INSERT INTO users(id,github_id,github_login) VALUES ('${uid}','4242','cv-user');
      ALTER TABLE cv_analyses DROP CONSTRAINT cv_analyses_user_id_fkey;
      ALTER TABLE cv_generated_content DROP CONSTRAINT cv_generated_content_user_id_fkey;
      INSERT INTO cv_analyses(user_id,analysis_data,expires_at) VALUES ('4242','{}',now()),('9999','{}',now());
      INSERT INTO cv_generated_content(user_id,role,content) VALUES ('4242','Backend','{}'),('${uid}','Frontend','{}');
      ALTER TABLE cv_analyses ADD CONSTRAINT cv_analyses_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE NOT VALID;
      ALTER TABLE cv_generated_content ADD CONSTRAINT cv_generated_content_user_id_fkey FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE NOT VALID;`);

    for (const { sql } of laterMigrations()) await db.exec(sql);
    for (const { sql } of laterMigrations()) await db.exec(sql);

    for (const table of ["cv_analyses", "cv_generated_content"]) {
      const { rows } = await db.query(
        `SELECT user_id FROM ${table} WHERE user_id <> $1`,
        [uid]
      );
      assert.equal(rows.length, 0, `${table}: rows not keyed by users.id must be removed`);
      const {
        rows: [fk],
      } = await db.query(
        "SELECT convalidated FROM pg_constraint WHERE conname = $1",
        [`${table}_user_id_fkey`]
      );
      assert.equal(fk.convalidated, true, `${table}: foreign key must be validated`);
    }
    assert.equal(
      (await db.query("SELECT count(*)::int AS n FROM cv_generated_content")).rows[0].n,
      1,
      "Rows already keyed by users.id are kept"
    );

    // The GitHub id is not a users.id, so it can't be the cache key.
    await assert.rejects(
      db.exec(`INSERT INTO cv_analyses(user_id,analysis_data,expires_at) VALUES ('4242','{}',now())`),
      /foreign key/
    );
    await db.exec(`INSERT INTO cv_analyses(user_id,analysis_data,expires_at) VALUES ('${uid}','{}',now())`);

    await db.query("SELECT delete_app_user($1,$2)", [uid, "4242"]);
    for (const table of ["cv_analyses", "cv_generated_content"]) {
      const { rows } = await db.query(`SELECT count(*)::int AS n FROM ${table}`);
      assert.equal(rows[0].n, 0, `${table} rows must be removed with the account`);
    }
    console.log(
      "AI Resume cache checks passed: keyed by users.id, stale GitHub-id rows removed, foreign key validated, account deletion cascades."
    );
  } finally {
    await db.close();
  }
}

async function checkAchievementCache() {
  const db = await createTestDatabase();
  try {
    await db.exec(fs.readFileSync("supabase/schema.sql", "utf8"));
    await db.exec(`
      INSERT INTO users(id, github_id, github_login) VALUES ('u', '101', 'alice');
      INSERT INTO user_github_accounts
        (id, user_id, github_id, github_login, access_token_encrypted, access_token_iv)
        VALUES ('link', 'u', '202', 'bob', 'enc', 'iv');
      INSERT INTO user_github_achievements(user_id, github_login)
        VALUES ('u', 'bob');`);
    for (const { sql } of laterMigrations()) await db.exec(sql);
    const cachedIds = async () =>
      (await db.query("SELECT github_id FROM user_github_achievements ORDER BY github_id"))
        .rows.map((row) => row.github_id);
    assert.deepEqual(await cachedIds(), [], "Legacy cache ownership is unknown");
    const writeLinked = `INSERT INTO user_github_achievements
      (user_id, github_id, github_login, linked_account_id)
      VALUES ('u', '202', 'bob', 'link')
      ON CONFLICT (user_id, github_id) DO UPDATE SET github_login = excluded.github_login`;
    await db.exec(`INSERT INTO user_github_achievements(user_id, github_id, github_login)
      VALUES ('u', '101', 'alice')`);
    await db.exec(writeLinked);
    await db.exec(writeLinked);
    for (const { sql } of laterMigrations()) await db.exec(sql);
    assert.deepEqual(await cachedIds(), ["101", "202"]);
    await db.exec("DELETE FROM user_github_accounts WHERE id = 'link'");
    assert.deepEqual(await cachedIds(), ["101"]);
    await assert.rejects(db.exec(writeLinked), { code: "23503" });
  } finally {
    await db.close();
  }
}

module.exports = { createTestDatabase, applySchema, laterMigrations };
if (require.main === module)
  main()
    .then(checkLegacyUpgrade)
    .then(checkGamification)
    .then(checkCvCache)
    .then(checkAchievementCache)
    .then(checkAdminPanel)
    .then(checkAdminInsights)
    .then(checkGrowth)
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
