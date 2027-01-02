import { checkedExportQuery } from "@/lib/export-query";
/**
 * GET /api/user/export
 *
 * Returns a ZIP archive containing all user-owned data in portable formats:
 *
 *   metadata.json        – export envelope (version, timestamp, userId)
 *   profile.json         – account settings and preferences (secrets redacted),
 *                          sign-up source, active days and leaderboard block
 *   goals.json           – goals + recurring goal history
 *   streaks.json         – streak freezes, milestones, and snapshot history
 *   contributions.csv       – dated metric snapshots in CSV format
 *   webhook-deliveries.json – webhook delivery history (payloads omitted, secrets redacted)
 *
 * Security guarantees
 * ────────────────────
 *  • Only the authenticated requesting user's data is ever included.
 *  • Any column whose name matches a sensitive pattern is replaced with
 *    "[REDACTED]" before it reaches the ZIP.
 *  • Rate limited to one export per hour (shared with the JSON export
 *    endpoint — both write to `data_export_audit` with action = 'export').
 *  • Every export is logged to `data_export_audit` with IP and User-Agent
 *    for forensic purposes.
 */

import { getServerSession } from "@/lib/server-session";
import { NextRequest, NextResponse } from "next/server";
import { strToU8, zipSync } from "fflate";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { toCsv } from "@/lib/csv";
import { readAccountRecords } from "@/lib/export-account-records";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

const EXPORT_VERSION = "1";

/** 1 export per hour per user (shared with /api/user/data-export). */
const RATE_LIMIT_MS = 60 * 60 * 1000;

// ---------------------------------------------------------------------------
// Security helpers
// ---------------------------------------------------------------------------

const SENSITIVE_PATTERNS = [
  /token/i,
  /secret/i,
  /password/i,
  /api_key/i,
  /access_key/i,
  /refresh/i,
  /credential/i,
  /private/i,
  /\bauth\b/i,
  /iv$/i, // encrypted IV columns
  /hash$/i, // hashed credentials
];

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_PATTERNS.some((re) => re.test(key));
}

function redact(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(redact);
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = isSensitiveKey(k) ? "[REDACTED]" : redact(v);
    }
    return out;
  }
  return value;
}

// ---------------------------------------------------------------------------
// Audit / rate-limit helpers  (shared table with data-export)
// ---------------------------------------------------------------------------

/**
 * Claims this hour's export slot by writing the audit row up front.
 *
 * Checking for a recent export and only writing the audit row after the
 * archive was built let two concurrent requests both pass the check before
 * either wrote anything. Instead, every request inserts its claim first and
 * then looks at the earliest claim in the window: the earliest one
 * (created_at, then id, so the answer is the same for every racer) wins, and
 * a losing request deletes its own claim and is rate-limited. The winning
 * claim doubles as the audit row, so a successful export still leaves
 * exactly one row. Returns the claim id, or the Date the winning export
 * started when this request loses.
 */
async function claimExport(
  userId: string,
  req: NextRequest
): Promise<{ claimId: string } | { blockedSince: Date }> {
  const ip =
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
    req.headers.get("x-real-ip") ??
    null;

  const { data: claim } = checkedExportQuery(
    await supabaseAdmin
      .from("data_export_audit")
      .insert({
        user_id: userId,
        action: "export",
        ip,
        user_agent: req.headers.get("user-agent") ?? null,
      })
      .select("id, created_at")
      .single()
  );
  if (!claim) throw new Error("Export data is unavailable");

  const since = new Date(Date.now() - RATE_LIMIT_MS).toISOString();
  const { data: earliest } = checkedExportQuery(
    await supabaseAdmin
      .from("data_export_audit")
      .select("id, created_at")
      .eq("user_id", userId)
      .eq("action", "export")
      .gte("created_at", since)
      .order("created_at", { ascending: true })
      .order("id", { ascending: true })
      .limit(1)
      .maybeSingle()
  );

  if (earliest && earliest.id !== claim.id) {
    await releaseExportClaim(claim.id as string);
    return { blockedSince: new Date(earliest.created_at as string) };
  }
  return { claimId: claim.id as string };
}

/** Removes a claim whose export never completed, so it can be retried. */
async function releaseExportClaim(claimId: string): Promise<void> {
  await supabaseAdmin.from("data_export_audit").delete().eq("id", claimId);
}

// ---------------------------------------------------------------------------
// Data collectors
// ---------------------------------------------------------------------------

/**
 * Profile: account settings, preferences.  Secrets are omitted at query level.
 * Also returns the user's webhook ids so delivery history can reuse this
 * user-scoped webhook_configs lookup instead of querying the table again.
 */
async function collectProfile(userId: string, githubId: string) {
  const { data: user } = checkedExportQuery(
    await supabaseAdmin
      .from("users")
      .select(
        "id, github_login, bio, is_public, leaderboard_opt_in, weekly_digest_opt_in, public_widgets, timezone, created_at"
      )
      .eq("id", userId)
      .single()
  );

  const { data: linked } = checkedExportQuery(
    await supabaseAdmin
      .from("user_github_accounts")
      .select("id, github_id, github_login, added_at")
      .eq("user_id", userId)
  );

  const { data: webhooks } = checkedExportQuery(
    await supabaseAdmin
      .from("webhook_configs")
      .select("id, name, url, events, is_enabled, created_at")
      .eq("user_id", userId)
  );

  return {
    profile: redact({
      account: user ?? null,
      linkedAccounts: linked ?? [],
      webhooks: webhooks ?? [],
      ...(await readAccountRecords(userId, githubId)),
    }),
    webhookIds: (webhooks ?? []).map((webhook) => webhook.id as string),
  };
}

const HISTORY_PAGE_SIZE = 500;
// The ZIP is built in memory. If history exceeds this bound, fail the export
// instead of returning an archive that silently omits rows.
const MAX_HISTORY_ROWS = 20_000;
const MAX_HISTORY_PAGES = 100;

async function readHistory<T extends { id: string }>(
  readPage: (
    after: string | undefined,
    limit: number
  ) => PromiseLike<{ data: T[] | null; error: unknown }>
): Promise<T[]> {
  const rows: T[] = [];
  let after: string | undefined;

  for (let page = 0; page < MAX_HISTORY_PAGES; page++) {
    // Request one row beyond the budget so an export exactly at the limit
    // can still succeed. Check for an empty page, not a short page, since
    // a self-hosted PostgREST instance can cap the size of each response.
    const limit = Math.min(
      HISTORY_PAGE_SIZE,
      MAX_HISTORY_ROWS + 1 - rows.length
    );
    const { data } = checkedExportQuery(await readPage(after, limit));
    if (!data?.length) return rows;

    const lastId = data[data.length - 1].id;
    if (lastId === after || rows.length + data.length > MAX_HISTORY_ROWS) {
      break;
    }

    rows.push(...data);
    after = lastId;
  }

  throw new Error("Export history exceeds the supported pagination budget");
}

function descendingTimestamp(a: string | null, b: string | null): number {
  if (a === b) return 0;
  // Match the former Postgres DESC default for a nullable timestamp.
  if (a === null) return -1;
  if (b === null) return 1;
  return Date.parse(b) - Date.parse(a);
}

/** Goals: current goals + historical periods for recurring goals. */
async function collectGoals(userId: string) {
  const { data: goals } = checkedExportQuery(
    await supabaseAdmin
      .from("goals")
      .select(
        "id, title, target, current, unit, repo, category, is_public, recurrence, deadline, period_start, last_synced_at, created_at"
      )
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
  );

  const history = await readHistory((after, limit) => {
    const query = supabaseAdmin
      .from("goal_history")
      .select(
        "id, goal_id, period_start, period_end, target, achieved, completed, created_at"
      )
      .eq("user_id", userId)
      .order("id")
      .limit(limit);
    return after === undefined ? query : query.gt("id", after);
  });
  history.sort((a, b) => descendingTimestamp(a.period_end, b.period_end));

  return { goals: goals ?? [], goalHistory: history };
}

/** Streaks: freezes, milestones, and metric snapshots used for streak history. */
async function collectStreaks(userId: string) {
  const { data: freezes } = checkedExportQuery(
    await supabaseAdmin
      .from("streak_freezes")
      .select("id, freeze_date, created_at")
      .eq("user_id", userId)
      .order("freeze_date", { ascending: false })
  );

  const { data: milestones } = checkedExportQuery(
    await supabaseAdmin
      .from("streak_milestones")
      .select("id, streak_count, achieved_at")
      .eq("user_id", userId)
      .order("achieved_at", { ascending: false })
  );

  return {
    freezes: freezes ?? [],
    milestones: milestones ?? [],
  };
}

/** Read once so both files in the archive describe the same snapshots. */
async function collectSnapshots(userId: string) {
  const snapshots = await readHistory((after, limit) => {
    const query = supabaseAdmin
      .from("metric_snapshots")
      .select("id, snapshot_at, commits, prs_open, prs_merged, issues_closed")
      .eq("user_id", userId)
      .order("id")
      .limit(limit);
    return after === undefined ? query : query.gt("id", after);
  });
  snapshots.sort((a, b) => descendingTimestamp(a.snapshot_at, b.snapshot_at));
  return snapshots;
}

/**
 * Webhook deliveries: delivery history for the given webhooks, without payloads.
 * `webhookIds` must come from the exporting user's own webhook_configs rows.
 */
async function collectWebhookDeliveries(webhookIds: string[]) {
  if (webhookIds.length === 0) return [];

  const deliveries = await readHistory((after, limit) => {
    const query = supabaseAdmin
      .from("webhook_deliveries")
      .select(
        "id, webhook_id, event, status_code, success, error_message, delivered_at"
      )
      .in("webhook_id", webhookIds)
      .order("id")
      .limit(limit);
    return after === undefined ? query : query.gt("id", after);
  });
  deliveries.sort((a, b) =>
    descendingTimestamp(a.delivered_at, b.delivered_at)
  );
  return redact(deliveries);
}

// ---------------------------------------------------------------------------
// Route handler
// ---------------------------------------------------------------------------

export async function GET(req: NextRequest) {
  let claimId: string | null = null;
  try {
    // Authentication
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await resolveAppUser(session.githubId, session.githubLogin);
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const userId = user.id;

    // Rate limiting
    // Claim the slot before collecting anything, so a concurrent request
    // sees this export instead of also passing the check.
    const claim = await claimExport(userId, req);
    if ("blockedSince" in claim) {
      const retryMs =
        RATE_LIMIT_MS - (Date.now() - claim.blockedSince.getTime());
      const retrySeconds = Math.ceil(retryMs / 1000);
      return NextResponse.json(
        {
          error: "Rate limit exceeded. You may export your data once per hour.",
          retryAfterSeconds: retrySeconds,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retrySeconds) },
        }
      );
    }
    claimId = claim.claimId;

    // Collect all datasets in parallel for speed. Webhook deliveries reuse
    // the webhook_configs rows loaded for the profile, so that lookup runs
    // once and the deliveries read starts as soon as the profile resolves.
    const profilePromise = collectProfile(userId, session.githubId);
    const [{ profile }, goals, streaks, snapshots, webhookDeliveries] =
      await Promise.all([
        profilePromise,
        collectGoals(userId),
        collectStreaks(userId),
        collectSnapshots(userId),
        profilePromise.then(({ webhookIds: ids }) =>
          collectWebhookDeliveries(ids)
        ),
      ]);

    const snapshotHistory = snapshots.map(({ snapshot_at, commits }) => ({
      snapshot_at,
      commits,
    }));
    const contributionRows = snapshots.map(
      ({ snapshot_at, commits, prs_open, prs_merged, issues_closed }) => ({
        snapshot_at,
        commits,
        prs_open,
        prs_merged,
        issues_closed,
      })
    );

    const exportedAt = new Date().toISOString();

    const metadata = {
      version: EXPORT_VERSION,
      exportedAt,
      format: "devtrack-portable-export",
      userId,
      githubLogin: session.githubLogin ?? null,
      contents: [
        "metadata.json",
        "profile.json",
        "goals.json",
        "streaks.json",
        "contributions.csv",
        "webhook-deliveries.json",
      ],
    };

    // Build ZIP archive in memory.
    const enc = (s: string) => strToU8(s);
    const zip = zipSync(
      {
        "metadata.json": enc(JSON.stringify(metadata, null, 2)),
        "profile.json": enc(JSON.stringify(profile, null, 2)),
        "goals.json": enc(JSON.stringify(goals, null, 2)),
        "streaks.json": enc(
          JSON.stringify({ ...streaks, snapshotHistory }, null, 2)
        ),
        "contributions.csv": enc(toCsv(contributionRows)),
        "webhook-deliveries.json": enc(
          JSON.stringify(webhookDeliveries, null, 2)
        ),
      },
      // Level 6 is a good balance between speed and compression ratio.
      { level: 6 }
    );

    const dateSlug = exportedAt.slice(0, 10); // YYYY-MM-DD
    const filename = `devtrack-export-${dateSlug}.zip`;

    const response = new NextResponse(zip, {
      status: 200,
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Content-Length": String(zip.byteLength),
        "Cache-Control": "no-store",
      },
    });

    // The claim row written up front is this export's audit record.
    return response;
  } catch {
    // Count only exports whose datasets and archive were built successfully:
    // a failed export releases its claim for a retry.
    if (claimId) await releaseExportClaim(claimId).catch(() => {});
    return NextResponse.json(
      { error: "Export data is unavailable" },
      { status: 503 }
    );
  }
}
