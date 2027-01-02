// Runs against disposable PostgreSQL WASM; never connects to the configured live database.
const { PGlite } = require("@electric-sql/pglite");
const fs = require("node:fs");
const assert = require("node:assert/strict");
const path = require("node:path");

const MIGRATIONS_DIR = "supabase/migrations";
const BASELINE = "20261011000000_canonical_schema.sql";
// Baseline tables plus those added by later migrations.
const EXPECTED_TABLES = 40;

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
  try {
    await applySchema(db);
    await db.exec(`INSERT INTO users(id,github_id,github_login,email,is_public,leaderboard_opt_in,country,created_at) VALUES
        ('a','11','Alice','alice@example.com',true,true,'IN',now()),
        ('b','12','bot_ten%',NULL,true,true,'US',now()-interval '40 days'),
        ('c','13','carol',NULL,true,false,NULL,now()-interval '3 days');
      INSERT INTO leaderboard_snapshots(user_id,period,captured_on,rank,score_v2,tier,streak,commits,prs,reviews,active_days) VALUES
        ('a','all',current_date-1,2,700,'platinum',4,300,20,3,100),
        ('a','all',current_date,1,800,'diamond',5,400,30,3,110),
        ('b','all',current_date,2,600,'gold',0,90000,1,0,90),
        ('b','week',current_date,1,990,'legend',0,5,1,0,1);`);

    // Everything runs as the role the server uses.
    await db.exec("SET ROLE service_role");

    assert.deepEqual((await list({ sort: "score" })).rows.map((r) => r.login), ["Alice", "bot_ten%", "carol"]);
    assert.deepEqual((await list({ sort: "score", dir: "asc" })).rows.map((r) => r.login), ["bot_ten%", "Alice", "carol"]);
    assert.deepEqual((await list({ sort: "login", dir: "asc" })).rows.map((r) => r.id), ["a", "b", "c"]);
    assert.deepEqual((await list({ q: "%" })).rows.map((r) => r.id), ["b"], "search is literal");
    assert.deepEqual((await list({ tiers: ["diamond", "legend"] })).rows.map((r) => r.id), ["a"], "latest all-time standing only");
    assert.deepEqual((await list({ flagged: true })).rows.map((r) => r.flags), [["commit_rate"]]);
    assert.deepEqual((await list({ status: "opted_out" })).rows.map((r) => r.id), ["c"]);
    assert.deepEqual((await list({ country: "IN", score_min: 800, score_max: 800 })).rows.map((r) => r.id), ["a"]);
    const second = await list({ sort: "login", dir: "asc", limit: 1, offset: 1 });
    assert.equal(second.total, 3);
    assert.deepEqual(second.rows.map((r) => r.id), ["b"]);
    assert.ok((await list({})).rows.every((row) => !("email" in row) && !Object.values(row).includes("alice@example.com")), "emails must never leave the database");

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

    // A rejected hide leaves no trace, and the log can't be rewritten.
    await assert.rejects(db.query("SELECT admin_hide_player('a','no','1','boss')"), /check constraint/);
    assert.equal((await player("a")).listed, true);
    const log = (await one("SELECT admin_list_actions(50,0,NULL) AS r")).r;
    assert.equal(log.total, 4);
    assert.equal((await one("SELECT admin_list_actions(50,0,'hide') AS r")).r.total, 2);
    await assert.rejects(db.exec("DELETE FROM admin_actions"), /permission denied/);
    await assert.rejects(db.exec("UPDATE admin_actions SET reason='x'"), /permission denied/);

    await db.exec("RESET ROLE");
    const { rows: open } = await db.query(
      `SELECT proname FROM pg_proc WHERE pronamespace='public'::regnamespace AND proname LIKE 'admin\\_%'
       AND (has_function_privilege('anon', oid, 'EXECUTE') OR has_function_privilege('authenticated', oid, 'EXECUTE'))`
    );
    assert.deepEqual(open, [], "browser roles must not run admin functions");

    // The block goes with the account; the log stays.
    await hide("b");
    await db.query("SELECT delete_app_user('b','12')");
    assert.equal((await one("SELECT count(*)::int AS n FROM leaderboard_blocks")).n, 0);
    assert.equal((await one("SELECT count(*)::int AS n FROM admin_actions")).n, 5);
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
  const review = (id, checked) =>
    call("admin_review_player($1,$2,'Looks real','1','boss')", [id, checked]);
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
        ('b','all',current_date,2,600,'gold',0,90000,1,0,90);`);
    await db.exec("SET ROLE service_role");

    for (const [filters, expected] of [
      [{ countries: ["IN", "US"] }, "a,b,c,e"],
      [{ country: "IN" }, "a,b,e"], // what part 1 of the panel sends
      [{ region: "GUJARAT" }, "a,b,e"],
      [{ countries: ["IN"], city: "surat" }, "a,e"],
      [{ college: "nirma university" }, "a,b,e"],
      [{ place: "set" }, "a,b,c,e"],
      [{ place: "none" }, "d"],
      [{ place: "college" }, "a,b,e"],
      [{ prs_min: 2 }, "a"],
      [{ reviews_max: 0 }, "b"],
      [{ active_min: 90, active_max: 99 }, "b"],
      [{ rate_min: 1000 }, "b"],
      [{ level_min: 9 }, "a"],
      [{ rank_max: 1 }, "a"],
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
    assert.equal((await insights({ days: 30, step: 3 })).board.length, 1);
    assert.equal((await insights({ days: 365, countries: ["US"] })).players, 1);

    // Checked players leave the list until their numbers change.
    const unchecked = { flagged: true, checked: false };
    assert.equal(await ids(unchecked), "b");
    assert.equal((await review("a", true)).changed, false, "nothing to check without a flag");
    assert.equal((await review("b", true)).changed, true);
    assert.equal(await ids(unchecked), "");
    assert.equal((await call("admin_overview()")).flagged, 0);
    assert.equal((await call("admin_get_player('b')")).review.note, "Looks real");
    await db.exec("UPDATE leaderboard_snapshots SET commits=135000 WHERE user_id='b'");
    assert.equal(await ids(unchecked), "", "half as many again is still fine");
    await db.exec("UPDATE leaderboard_snapshots SET commits=135001 WHERE user_id='b'");
    assert.equal(await ids(unchecked), "b");
    await review("b", true);
    await db.exec("UPDATE leaderboard_snapshots SET prs=5000 WHERE user_id='b'");
    assert.equal(await ids(unchecked), "b", "a new kind of flag brings them back");
    assert.equal((await review("b", false)).changed, true);
    assert.equal((await review("b", false)).changed, false);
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

    assert.equal(await call("admin_save_view('India','country=IN','1','boss')"), true);
    assert.equal(await call("admin_save_view('INDIA','country=US','1','boss')"), false, "names are unique");
    const [view] = await call("admin_list_views()");
    assert.equal(view.query, "country=IN");
    assert.equal(await call("admin_delete_view($1,'1','boss')", [view.id]), true);
    assert.equal(await call("admin_delete_view($1,'1','boss')", [view.id]), false);

    await db.exec("RESET ROLE");
    await review("b", true);
    await db.query("SELECT delete_app_user('b','12')");
    assert.equal(await count("admin_reviews"), 0);
    console.log(
      "Admin insights checks passed: place filters, one row per place, graphs, review marks, all-or-nothing bulk changes, saved views."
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
    .catch((error) => {
      console.error(error);
      process.exitCode = 1;
    });
