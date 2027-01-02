import { checkedExportQuery } from "@/lib/export-query";
import { csvCell } from "@/lib/csv";
import { getServerSession } from "@/lib/server-session";
import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { TOUCH_COOKIE } from "@/lib/acquisition";
import { readAccountRecords } from "@/lib/export-account-records";
import { clearLeaderboardCache } from "@/lib/leaderboard";
import { invalidatePublicProfile } from "@/lib/public-profile-tags";

export const dynamic = "force-dynamic";

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** How long a user must wait between data exports (milliseconds). */
const EXPORT_RATE_LIMIT_MS = 60 * 60 * 1000; // 1 hour

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Scrubs any key whose name contains a sensitive keyword.
 * Operates recursively so nested objects (e.g. webhook payload JSON) are also
 * cleaned before they appear in the export.
 *
 * We chose a recursive key-scanner rather than an allowlist because the
 * schema evolves: a new column named `secret_key` added to any table is
 * automatically redacted without a code change.
 */
const SENSITIVE_KEY_PATTERNS = [
  /token/i,
  /secret/i,
  /password/i,
  /api_key/i,
  /access_key/i,
  /refresh/i,
  /credential/i,
  /private/i,
  /auth/i,
];

function isSensitiveKey(key: string): boolean {
  return SENSITIVE_KEY_PATTERNS.some((re) => re.test(key));
}

function redactSensitiveFields(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactSensitiveFields);
  }

  if (value !== null && typeof value === "object") {
    const result: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      result[k] = isSensitiveKey(k) ? "[REDACTED]" : redactSensitiveFields(v);
    }
    return result;
  }

  return value;
}

/** Rows asked for per request; the API returns at most 1,000 however many are asked for. */
const DELIVERY_PAGE_SIZE = 1000;
/** Most deliveries one export carries, the same bound the ZIP export puts on history. */
const MAX_DELIVERY_ROWS = 20_000;

/**
 * The deliveries for the given webhooks, newest first, up to MAX_DELIVERY_ROWS
 * so a very busy webhook cannot run the request past its time limit. Deliveries pile up with
 * every event sent and are never pruned, and a single query is cut off at the
 * API's row limit, so a busy webhook's history was exported only in part.
 * `id` breaks ties so pages neither overlap nor skip rows, and each page
 * continues after the rows already read in case the server returns fewer than
 * were asked for.
 */
async function readWebhookDeliveries(webhookIds: string[]) {
  const rows: unknown[] = [];
  // One row past the bound tells a full history from a cut one.
  while (rows.length <= MAX_DELIVERY_ROWS) {
    const { data } = checkedExportQuery(
      await supabaseAdmin
        .from("webhook_deliveries")
        // `payload` and `response_body` may contain tokens embedded in JSON; the
        // redactSensitiveFields pass below will scrub any recognised key names.
        .select(
          "id, webhook_id, event, payload, status_code, success, error_message, delivered_at"
        )
        .in("webhook_id", webhookIds)
        .order("delivered_at", { ascending: false })
        .order("id", { ascending: true })
        .range(
          rows.length,
          Math.min(rows.length + DELIVERY_PAGE_SIZE, MAX_DELIVERY_ROWS + 1) - 1
        )
    );
    if (!data || data.length === 0) break;
    rows.push(...data);
  }
  return {
    deliveries: rows.slice(0, MAX_DELIVERY_ROWS),
    truncated: rows.length > MAX_DELIVERY_ROWS,
  };
}

/** A year of daily rows for each of the three boards. */
const MAX_LEADERBOARD_SNAPSHOT_ROWS = 3 * 366;

/**
 * The user's leaderboard snapshots, newest day first, up to
 * MAX_LEADERBOARD_SNAPSHOT_ROWS. A year across three boards (1,098 rows)
 * exceeds the API's 1,000-row cap, so a single `.limit()` query dropped the
 * oldest rows. `period` breaks ties on the same day so pages neither overlap
 * nor skip rows, and each page continues after the rows already read in case
 * the server returns fewer than were asked for.
 */
async function readLeaderboardSnapshots(userId: string) {
  const rows: unknown[] = [];
  while (rows.length < MAX_LEADERBOARD_SNAPSHOT_ROWS) {
    const { data } = checkedExportQuery(
      await supabaseAdmin
        .from("leaderboard_snapshots")
        .select(
          "period, captured_on, rank, score_v2, tier, streak, commits, prs, reviews, active_days, repos"
        )
        .eq("user_id", userId)
        .order("captured_on", { ascending: false })
        .order("period", { ascending: true })
        .range(
          rows.length,
          Math.min(
            rows.length + DELIVERY_PAGE_SIZE,
            MAX_LEADERBOARD_SNAPSHOT_ROWS
          ) - 1
        )
    );
    if (!data || data.length === 0) break;
    rows.push(...data);
  }
  return rows.slice(0, MAX_LEADERBOARD_SNAPSHOT_ROWS);
}

/**
 * Writes an audit row to `data_export_audit`.  Non-fatal — a logging failure
 * must never block the export or the delete.
 *
 * Schema (create once in a migration):
 *
 *   create table data_export_audit (
 *     id          uuid primary key default gen_random_uuid(),
 *     user_id     uuid not null references users(id) on delete cascade,
 *     action      text not null,          -- 'export' | 'delete'
 *     ip          text,
 *     user_agent  text,
 *     created_at  timestamptz not null default now()
 *   );
 */
async function writeAuditLog(
  userId: string,
  action: "export" | "delete",
  req: NextRequest | null
): Promise<void> {
  try {
    const ip =
      req?.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      req?.headers.get("x-real-ip") ??
      null;
    const userAgent = req?.headers.get("user-agent") ?? null;

    await supabaseAdmin.from("data_export_audit").insert({
      user_id: userId,
      action,
      ip,
      user_agent: userAgent,
    });
  } catch (err) {
    // Intentionally swallowed — audit failure must not fail the request.
    console.error("[audit] Failed to write audit log:", err);
  }
}

/**
 * Claims this hour's export slot by writing the audit row up front.
 *
 * Checking for a recent export and only writing the audit row after the
 * data was collected let two concurrent requests both pass the check
 * before either wrote anything. Instead, every request inserts its claim
 * first and then looks at the earliest claim in the window: the earliest
 * one (created_at, then id, so the answer is the same for every racer)
 * wins, and a losing request deletes its own claim and is rate-limited.
 * The winning claim doubles as the audit row, so a successful export
 * still leaves exactly one row. Returns the claim id, or the Date the
 * winning export started when this request loses.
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

  const since = new Date(Date.now() - EXPORT_RATE_LIMIT_MS).toISOString();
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
// GET — Export user data
// ---------------------------------------------------------------------------

/**
 * Why no re-authentication step?
 *
 * The project has no existing re-auth pattern (no `/api/auth/reauth` route,
 * no password column, no TOTP infrastructure visible in the codebase). The
 * only identity provider is GitHub OAuth, and re-triggering that flow from an
 * API route would require a redirect, breaking the JSON contract of this
 * endpoint.
 *
 * Instead we apply the safest alternative that fits the existing architecture:
 *   1. Rate limiting — at most one export per hour per user, enforced via the
 *      audit log so it survives server restarts.
 *   2. Audit logging — every export is recorded with timestamp, IP, and UA so
 *      suspicious patterns can be detected after the fact.
 *
 * If a re-auth pattern is introduced in the future, add a
 * `requiresRecentAuth()` guard here before the rate-limit check.
 */
export async function GET(req: NextRequest) {
  let claimId: string | null = null;
  try {
    // --- Authentication --------------------------------------------------
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await resolveAppUser(session.githubId, session.githubLogin);
    if (!user) {
      return NextResponse.json({ error: "User not found" }, { status: 404 });
    }

    const format = req.nextUrl.searchParams.get("format"); // "csv" | null (default: json)

    // --- Rate limiting ---------------------------------------------------
    // Claim the slot before collecting anything, so a concurrent request
    // sees this export instead of also passing the check.
    const claim = await claimExport(user.id, req);
    if ("blockedSince" in claim) {
      const retryAfterMs =
        EXPORT_RATE_LIMIT_MS - (Date.now() - claim.blockedSince.getTime());
      const retryAfterSecs = Math.ceil(retryAfterMs / 1000);
      return NextResponse.json(
        {
          error: "Rate limit exceeded. You may export your data once per hour.",
          retryAfterSeconds: retryAfterSecs,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSecs),
          },
        }
      );
    }
    claimId = claim.claimId;

    // --- Data collection -------------------------------------------------
    // Every query is scoped to `user.id` which was resolved from the
    // authenticated session — there is no user-supplied target ID, so IDOR
    // is not possible with the current design.

    const sections: Record<string, unknown> = {};

    const { data: userData } = checkedExportQuery(
      await supabaseAdmin
        .from("users")
        .select("id, github_login, is_public, leaderboard_opt_in, created_at")
        .eq("id", user.id)
        .single()
    );
    if (userData) {
      sections.user = {
        githubLogin: userData.github_login,
        isPublic: userData.is_public,
        leaderboardOptIn: userData.leaderboard_opt_in,
        createdAt: userData.created_at,
      };
    }

    const { data: goals } = checkedExportQuery(
      await supabaseAdmin
        .from("goals")
        .select(
          "id, user_id, title, target, current, unit, repo, category, is_public, recurrence, deadline, period_start, created_at, updated_at"
        )
        .eq("user_id", user.id)
    );
    sections.goals = goals || [];

    const { data: goalHistory } = checkedExportQuery(
      await supabaseAdmin
        .from("goal_history")
        .select(
          "id, goal_id, user_id, period_start, period_end, target, achieved, completed, created_at"
        )
        .eq("user_id", user.id)
        .order("period_end", { ascending: false })
    );
    sections.goalHistory = goalHistory || [];

    const { data: snapshots } = checkedExportQuery(
      await supabaseAdmin
        .from("metric_snapshots")
        .select(
          "id, user_id, commits, prs_open, prs_merged, issues_closed, snapshot_at"
        )
        .eq("user_id", user.id)
        .order("snapshot_at", { ascending: false })
        .limit(1000)
    );
    sections.metricSnapshots = snapshots || [];

    const { data: webhooks } = checkedExportQuery(
      await supabaseAdmin
        .from("webhook_configs")
        // Intentionally exclude any secret/signing columns that may be added later;
        // the redactSensitiveFields pass below is a second safety net.
        .select("id, name, url, events, is_enabled, created_at")
        .eq("user_id", user.id)
    );
    sections.webhooks = webhooks || [];

    const webhookIds = webhooks?.map((w) => w.id) ?? [];
    // PostgREST rejects an empty `in` filter, which would fail the whole export
    // with a 503 for a user who has no webhooks, so only query deliveries when
    // there is a webhook to match.
    const { deliveries, truncated } =
      webhookIds.length > 0
        ? await readWebhookDeliveries(webhookIds)
        : { deliveries: [], truncated: false };
    sections.webhookDeliveries = deliveries;
    // Only present when older deliveries were left out, so it can't pass for
    // the whole history.
    if (truncated) sections.webhookDeliveriesTruncated = true;

    const { data: streakFreezes } = checkedExportQuery(
      await supabaseAdmin
        .from("streak_freezes")
        .select("id, user_id, freeze_date, created_at")
        .eq("user_id", user.id)
    );
    sections.streakFreezes = streakFreezes || [];

    const { data: streakMilestones } = checkedExportQuery(
      await supabaseAdmin
        .from("streak_milestones")
        .select("id, user_id, streak_count, achieved_at")
        .eq("user_id", user.id)
    );
    sections.streakMilestones = streakMilestones || [];

    const { data: linkedAccounts } = checkedExportQuery(
      await supabaseAdmin
        .from("user_github_accounts")
        // Deliberately omit any token columns — only identity fields are exported.
        .select("id, user_id, github_id, github_login, added_at")
        .eq("user_id", user.id)
    );
    sections.linkedAccounts = linkedAccounts || [];

    const { data: localCodingSessions } = checkedExportQuery(
      await supabaseAdmin
        .from("local_coding_sessions")
        .select(
          "id, user_id, date, total_seconds, file_count, project_count, created_at, updated_at"
        )
        .eq("user_id", user.id)
        .order("date", { ascending: false })
        .limit(365)
    );
    sections.localCodingSessions = localCodingSessions || [];

    const { data: progress } = checkedExportQuery(
      await supabaseAdmin
        .from("user_progress")
        .select("user_id, xp, level, tier, best_tier, best_rank, updated_at")
        .eq("user_id", user.id)
    );
    sections.progress = progress || [];

    sections.leaderboardSnapshots = await readLeaderboardSnapshots(user.id);

    const { data: seasonResults } = checkedExportQuery(
      await supabaseAdmin
        .from("season_results")
        .select("season, rank, score_v2, tier, finalized_at")
        .eq("user_id", user.id)
    );
    sections.seasonResults = seasonResults || [];

    Object.assign(
      sections,
      await readAccountRecords(user.id, session.githubId)
    );

    // --- Redact any sensitive fields that slipped through the column selects --
    const redactedSections = redactSensitiveFields(sections) as Record<
      string,
      unknown
    >;

    const exportPayload = {
      exportedAt: new Date().toISOString(),
      userId: user.id,
      githubLogin: session.githubLogin,
      sections: redactedSections,
    };

    let response: NextResponse;
    if (format === "csv") {
      // Flatten goals section to CSV
      const goals = (redactedSections as any)?.goals ?? [];
      const headers = [
        "id",
        "title",
        "target",
        "current",
        "unit",
        "recurrence",
        "deadline",
        "created_at",
      ];
      // csvCell applies RFC 4180 quoting ("" for embedded quotes). JSON.stringify
      // must not be used here: its \" escapes are not valid CSV, so a goal
      // title containing a quote or newline is corrupted in spreadsheets.
      const rows = goals.map((g: Record<string, unknown>) =>
        headers.map((h) => csvCell(g[h])).join(",")
      );
      const csv = [headers.join(","), ...rows].join("\n");
      response = new NextResponse(csv, {
        headers: {
          "Content-Type": "text/csv",
          "Content-Disposition": `attachment; filename="devtrack-export-${session.githubLogin}.csv"`,
        },
      });
    } else {
      response = NextResponse.json(exportPayload);
    }

    // The claim row written up front is this export's audit record.
    return response;
  } catch {
    // Count only exports whose data was successfully collected and
    // serialized: a failed export releases its claim for a retry.
    if (claimId) await releaseExportClaim(claimId).catch(() => {});
    return NextResponse.json(
      { error: "Export data is unavailable" },
      { status: 503 }
    );
  }
}

// ---------------------------------------------------------------------------
// DELETE — Delete account
// ---------------------------------------------------------------------------

export async function DELETE(req: NextRequest) {
  // --- Authentication --------------------------------------------------
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  // --- Confirmation guard ----------------------------------------------
  const body = await req.json().catch(() => ({}));
  const confirmText =
    body && typeof body === "object" && !Array.isArray(body)
      ? body.confirmText
      : undefined;

  if (confirmText !== "DELETE") {
    return NextResponse.json(
      { error: "Please type DELETE to confirm account deletion" },
      { status: 400 }
    );
  }

  // --- Audit log (before deletion so the row still exists) -------------
  await writeAuditLog(user.id, "delete", req);

  // The stored login, read before the row goes: after a GitHub rename the
  // session can still carry the old one, and the cached profile lives
  // under the current name.
  const storedLogin = await supabaseAdmin
    .from("users")
    .select("github_login")
    .eq("id", user.id)
    .maybeSingle()
    .then(
      ({ data }) => data?.github_login,
      () => null
    );

  // One database transaction checks stable ownership and cascades the whole deletion.
  try {
    const { data, error } = await supabaseAdmin.rpc("delete_app_user", {
      p_user_id: user.id,
      p_github_id: session.githubId,
    });
    if (error)
      return NextResponse.json(
        { error: "Account deletion is unavailable" },
        { status: 503 }
      );
    if (!data)
      return NextResponse.json({ error: "User not found" }, { status: 404 });
  } catch {
    return NextResponse.json(
      { error: "Account deletion is unavailable" },
      { status: 503 }
    );
  }

  // --- Evict cached public data -----------------------------------------
  // #934: the leaderboard and the public profile are cached for hours, so
  // without this a deleted account stays listed and its profile stays
  // viewable until the caches expire. The account is already gone, so a
  // failed eviction is logged rather than reported as a failed deletion.
  const logins = new Set(
    [storedLogin, session.githubLogin]
      .filter((login): login is string => Boolean(login))
      .map((login) => login.toLowerCase())
  );
  try {
    await clearLeaderboardCache({ remove: [...logins] });
  } catch (err) {
    console.error("[account-deletion] Failed to clear leaderboard cache:", err);
  }
  for (const login of logins) {
    try {
      invalidatePublicProfile(login);
    } catch (err) {
      console.error(
        "[account-deletion] Failed to invalidate public profile cache:",
        err
      );
    }
  }

  // --- Clear cookies ---------------------------------------------------
  const response = NextResponse.json({
    success: true,
    message: "Your account has been deleted. You will be signed out.",
  });

  const names = new Set([
    "next-auth.session-token",
    "__Secure-next-auth.session-token",
    ...req.cookies
      .getAll()
      .map((cookie) => cookie.name)
      .filter((name) =>
        /^(?:__Secure-)?next-auth\.session-token(?:\.\d+)?$/.test(name)
      ),
  ]);
  for (const name of names)
    response.cookies.set({
      name,
      value: "",
      httpOnly: true,
      sameSite: "lax",
      secure: name.startsWith("__Secure-"),
      path: "/",
      expires: new Date(0),
    });
  response.cookies.delete(TOUCH_COOKIE);

  return response;
}
