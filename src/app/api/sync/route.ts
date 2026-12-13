import { NextRequest, NextResponse } from "next/server";
import { authOptions } from "@/lib/auth";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAllAccounts } from "@/lib/github-accounts";
import { githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  getUserSyncStatusSummary,
  syncUserGitHubIncremental,
} from "@/lib/github-incremental-sync";
import {
  GitHubSyncError,
  sanitizeSyncErrorMessage,
} from "@/lib/github-sync-backoff";
import { defaultSyncCheckpointStore } from "@/lib/github-sync-store";
import { invalidateUserMetricsCache } from "@/lib/metrics-cache";
import { resolveGitHubAccountCredentials } from "@/lib/resolve-metrics-account";
import { resolveAppUser } from "@/lib/resolve-user";
import { getServerSession } from "@/lib/server-session";
import { isSupabaseAdminAvailable, supabaseAdmin } from "@/lib/supabase-admin";
import { logError } from "@/lib/error-handler";

export const dynamic = "force-dynamic";

async function resolveVerifiedAccountScope(
  appUserId: string,
  primaryGithubId: string,
  rawAccountId: string | null
): Promise<
  | { ok: true; accountId?: string; isCombined: boolean }
  | { ok: false; response: NextResponse }
> {
  const parsed = parseAccountParam(rawAccountId);
  if (!parsed) {
    return {
      ok: false,
      response: invalidAccountParamResponse() as NextResponse,
    };
  }

  if (parsed.isCombined || !parsed.accountId) {
    return { ok: true, accountId: undefined, isCombined: parsed.isCombined };
  }

  if (parsed.accountId === primaryGithubId) {
    return { ok: true, accountId: primaryGithubId, isCombined: false };
  }

  const { data: linked } = await supabaseAdmin
    .from("user_github_accounts")
    .select("github_id")
    .eq("user_id", appUserId)
    .eq("github_id", parsed.accountId)
    .maybeSingle();

  if (!linked?.github_id) {
    return {
      ok: false,
      response: NextResponse.json(
        { error: "Account not found" },
        { status: 404 }
      ),
    };
  }

  return { ok: true, accountId: parsed.accountId, isCombined: false };
}

/**
 * GET /api/sync
 * Returns the authenticated user's persistent GitHub incremental sync status,
 * last successful sync timestamp, rate-limit metadata, and sanitized errors.
 */
export async function GET(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId || !session?.githubLogin) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseAdminAvailable) {
    return NextResponse.json(
      {
        status: "idle",
        inProgress: false,
        lastSyncedAt: null,
        nextRetryAt: null,
        rateLimitRemaining: null,
        rateLimitResetAt: null,
        lastError: null,
        lastErrorCode: null,
        totalItemsSynced: 0,
        checkpointsCount: 0,
        checkpoints: [],
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);
  if (!userRow) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const scope = await resolveVerifiedAccountScope(
    userRow.id,
    session.githubId,
    req.nextUrl.searchParams.get("accountId")
  );
  if (!scope.ok) return scope.response;

  try {
    const summary = await getUserSyncStatusSummary(
      userRow.id,
      defaultSyncCheckpointStore,
      scope.accountId
    );
    return NextResponse.json(summary, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    logError(error, {
      endpoint: "/api/sync",
      operation: "getSyncStatus",
      userId: userRow.id,
    });
    return NextResponse.json(
      { error: "Failed to load sync status" },
      { status: 500 }
    );
  }
}

/**
 * POST /api/sync
 * Runs an incremental GitHub GraphQL + ETag-conditional sync for the signed-in user.
 */
export async function POST(req: NextRequest) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId || !session?.githubLogin || !session?.accessToken) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  if (!isSupabaseAdminAvailable) {
    return NextResponse.json(
      { error: "Sync storage unavailable" },
      { status: 503 }
    );
  }

  const userRow = await resolveAppUser(session.githubId, session.githubLogin);
  if (!userRow) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  let bodyAccountId: string | null = null;
  const contentType = req.headers.get("content-type") ?? "";
  if (contentType.includes("application/json")) {
    try {
      const body = (await req.json()) as { accountId?: unknown };
      if (typeof body?.accountId === "string") {
        bodyAccountId = body.accountId;
      }
    } catch {
      return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
    }
  }

  const rawAccountId =
    req.nextUrl.searchParams.get("accountId") ?? bodyAccountId;
  const parsed = parseAccountParam(rawAccountId);
  if (!parsed) {
    return invalidAccountParamResponse();
  }

  const primary = {
    token: session.accessToken,
    githubId: session.githubId,
    githubLogin: session.githubLogin,
  };

  let targets = [primary];

  if (parsed.isCombined) {
    targets = await getAllAccounts(primary, userRow.id);
  } else if (parsed.accountId && parsed.accountId !== session.githubId) {
    const resolved = await resolveGitHubAccountCredentials(
      userRow.id,
      parsed.accountId,
      primary
    );
    if (!resolved) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }
    targets = [resolved];
  }

  const targetAccountScope =
    parsed.isCombined || !parsed.accountId ? undefined : parsed.accountId;

  let totalInserted = 0;

  try {
    let anyAlreadySyncing = false;
    let totalReposSynced = 0;
    let totalReposChecked = 0;
    let totalReposSkipped = 0;
    let totalReposPending = 0;
    let allNotModified = true;
    let anyPartial = false;
    const allErrors: Array<{ repo: string; code: string; message: string }> =
      [];

    for (const account of targets) {
      const result = await syncUserGitHubIncremental({
        userId: userRow.id,
        githubAccountId: account.githubId,
        githubLogin: account.githubLogin,
        token: account.token,
        store: defaultSyncCheckpointStore,
        timeBudgetMs: Math.floor(18_000 / Math.max(1, targets.length)),
      });

      if (result.alreadySyncing) {
        anyAlreadySyncing = true;
      } else {
        allNotModified = allNotModified && result.notModified;
      }
      totalInserted += result.commitsInserted;
      totalReposSynced += result.reposSynced;
      totalReposChecked += result.reposChecked;
      totalReposSkipped += result.reposSkipped ?? 0;
      totalReposPending += result.reposPending ?? 0;
      anyPartial = anyPartial || result.partial;
      if (result.errors.length > 0) {
        allErrors.push(...result.errors);
      }

      if (result.commitsInserted > 0) {
        await Promise.all([
          invalidateUserMetricsCache(account.githubLogin),
          invalidateUserMetricsCache(account.githubId),
        ]);
      }
    }

    if (totalInserted > 0) {
      await invalidateUserMetricsCache(userRow.id);
    }

    const summary = await getUserSyncStatusSummary(
      userRow.id,
      defaultSyncCheckpointStore,
      targetAccountScope
    );

    if (anyAlreadySyncing && totalReposChecked === 0) {
      return NextResponse.json(
        {
          alreadySyncing: true,
          summary,
        },
        { status: 409, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        synced: true,
        notModified: allNotModified,
        reposChecked: totalReposChecked,
        reposSynced: totalReposSynced,
        reposSkipped: totalReposSkipped,
        reposFailed: allErrors.length,
        reposPending: totalReposPending,
        commitsInserted: totalInserted,
        partial: anyPartial,
        errorsCount: allErrors.length,
        errors: allErrors,
        summary,
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (error) {
    if (totalInserted > 0) {
      await invalidateUserMetricsCache(userRow.id).catch(() => {});
    }

    const summary = await getUserSyncStatusSummary(
      userRow.id,
      defaultSyncCheckpointStore,
      targetAccountScope
    ).catch(() => null);

    if (error instanceof GitHubSyncError) {
      if (error.category === "auth_error") {
        return githubAuthErrorResponse();
      }

      if (
        error.category === "primary_rate_limit" ||
        error.category === "secondary_rate_limit"
      ) {
        const resetEpoch =
          error.rateLimit.resetAtEpoch ??
          (error.nextRetryAt
            ? Math.ceil(error.nextRetryAt.getTime() / 1000)
            : Math.ceil(Date.now() / 1000) + 60);
        const retryAfter = Math.max(
          1,
          error.rateLimit.retryAfterSeconds ??
            resetEpoch - Math.floor(Date.now() / 1000)
        );
        return NextResponse.json(
          {
            error: "GITHUB_RATE_LIMITED",
            message: error.message,
            rateLimit: {
              resetAt: error.rateLimit.resetAt?.toISOString() ?? null,
              resetAtEpoch: resetEpoch,
            },
            summary,
          },
          {
            status: 429,
            headers: {
              "Retry-After": String(retryAfter),
              "Cache-Control": "no-store",
            },
          }
        );
      }

      return NextResponse.json(
        {
          error: error.code,
          message: sanitizeSyncErrorMessage(error),
          summary,
        },
        { status: 502, headers: { "Cache-Control": "no-store" } }
      );
    }

    logError(error, {
      endpoint: "/api/sync",
      operation: "runIncrementalSync",
      userId: userRow.id,
    });

    return NextResponse.json(
      {
        error: "SYNC_FAILED",
        message: "GitHub synchronization failed.",
        summary,
      },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }
}
