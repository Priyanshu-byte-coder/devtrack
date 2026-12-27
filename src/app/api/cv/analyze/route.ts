import { toDatabaseJson } from "@/lib/database-json";
import { GitHubAuthError, githubAuthErrorResponse } from "@/lib/github-fetch";
import {
  githubRateLimitResponse,
  throwIfGitHubRateLimited,
} from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { checkCvRateLimit, refundCvRateLimit } from "@/lib/cv/cv-rate-limit";
import type {
  ContributionClassification,
  CVAnalyzeResponse,
} from "@/types/cv-types";

export const dynamic = "force-dynamic";

/** Fresh analyses allowed per user per hour (shared limiter, see checkCvRateLimit). */
const MAX_REQUESTS = process.env.NODE_ENV === "development" ? 100 : 3;

/**
 * Resolves the GitHub login string for the current session.
 * Falls back to calling GET /user if the session's githubLogin is absent
 * or looks like a stale/numeric value (e.g. "219068160").
 */
async function resolveGitHubLogin(
  sessionLogin: string | undefined | null,
  accessToken: string
): Promise<string> {
  // Valid login: non-empty and not purely numeric
  if (sessionLogin && !/^\d+$/.test(sessionLogin)) {
    return sessionLogin;
  }
  // Fallback: resolve via GitHub REST API
  const res = await githubRequest("https://api.github.com/user", {
    headers: {
      Authorization: `Bearer ${accessToken}`,
      Accept: "application/vnd.github+json",
    },
    cache: "no-store",
  });
  if (!res.ok) {
    if (res.status === 401) {
      throw new GitHubAuthError();
    }
    throwIfGitHubRateLimited(res);
    throw new Error(`Failed to resolve GitHub login: ${res.status}`);
  }
  const data = (await res.json()) as { login: string };
  return data.login;
}

/**
 * `cv_analyses.user_id` references `users(id)` (ON DELETE CASCADE), so the
 * cache must be keyed by the app user id, not the GitHub id. Writing the
 * GitHub id fails the foreign key and nothing is ever cached.
 */
async function loadCachedAnalysis(
  appUserId: string
): Promise<ContributionClassification | null> {
  const { data, error } = await supabaseAdmin
    .from("cv_analyses")
    .select("analysis_data")
    .eq("user_id", appUserId)
    .gte("expires_at", new Date().toISOString())
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) {
    throw error;
  }
  return (data?.analysis_data as unknown as ContributionClassification) ?? null;
}

/**
 * GET /api/cv/analyze
 *
 * Returns the cached analysis (24 h TTL) without touching GitHub, so the
 * Resume page can resume where the user left off. 404 when none exists.
 */
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  try {
    const appUser = await resolveAppUser(session.githubId, session.githubLogin);
    if (!appUser) {
      return NextResponse.json(
        { error: "Could not read cached analysis" },
        { status: 500 }
      );
    }
    const analysis = await loadCachedAnalysis(appUser.id);
    if (!analysis) {
      return NextResponse.json({ error: "No analysis yet" }, { status: 404 });
    }
    const response: CVAnalyzeResponse = { analysis, cached: true };
    return NextResponse.json(response);
  } catch (err) {
    console.error("CV analyze cache read error:", err);
    return NextResponse.json(
      { error: "Could not read cached analysis" },
      { status: 500 }
    );
  }
}

async function shouldBypassCache(request: Request): Promise<boolean> {
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("refresh") === "true") {
      return true;
    }
  } catch {
    // Ignore malformed relative URLs and fall back to body inspection.
  }

  try {
    const body = (await request.json()) as { refresh?: unknown } | null;
    return body?.refresh === true;
  } catch {
    return false;
  }
}

/**
 * POST /api/cv/analyze
 *
 * Fetches and classifies the authenticated user's GitHub contributions.
 * Returns a cached result when available (24 h TTL), unless `refresh=true`
 * (query param or JSON body) is explicitly requested by Re-scan GitHub.
 */
export async function POST(request: Request) {
  let rateLimitKey: string | null = null;
  let rateLimitCharged = false;

  try {
    /* ── 1. Auth ─────────────────────────────────────────────── */
    const session = await getServerSession(authOptions);

    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    if (session.error === "TokenRevoked") {
      return githubAuthErrorResponse();
    }

    const userId = session.githubId;
    const forceRefresh = await shouldBypassCache(request);
    // The cache is keyed by users.id; without it the analysis still runs,
    // it just isn't cached.
    const appUser = await resolveAppUser(session.githubId, session.githubLogin);

    /* ── 2. Cache check ──────────────────────────────────────── */
    let cached: ContributionClassification | null = null;
    if (!forceRefresh) {
      try {
        if (appUser) cached = await loadCachedAnalysis(appUser.id);
      } catch (cacheError) {
        console.warn(
          "CV analyze cache check failed in POST, continuing with fresh analysis:",
          cacheError
        );
      }
    }

    if (cached) {
      const response: CVAnalyzeResponse = { analysis: cached, cached: true };
      return NextResponse.json(response);
    }

    /* ── 3. Verify token & rate limiting (only fresh analyses count) ── */
    const accessToken = session.accessToken as string | undefined;
    if (!accessToken) {
      return githubAuthErrorResponse();
    }

    rateLimitKey = `cv-analyze:${userId}`;
    const retryAfter = await checkCvRateLimit(rateLimitKey, MAX_REQUESTS);

    if (retryAfter !== null) {
      return NextResponse.json(
        {
          error: `GitHub analysis is limited to ${MAX_REQUESTS} runs per hour. Try again in ${Math.ceil(retryAfter / 60)} min.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfter) },
        }
      );
    }

    rateLimitCharged = true;

    /* ── 4. Resolve login & fetch contributions ───────────────── */
    const githubLogin = await resolveGitHubLogin(
      session.githubLogin as string | undefined,
      accessToken
    );

    const { fetchContributionData } =
      await import("@/lib/cv/cv-github-fetcher");
    const { classifyContributions } = await import("@/lib/cv/cv-classifier");

    const contributionData = await fetchContributionData(
      accessToken,
      githubLogin
    );
    const analysis = classifyContributions(contributionData);

    /* ── 5. Cache in Supabase (24 h TTL) — non-fatal ─────────── */
    const now = new Date();
    const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    if (appUser) {
      const { error: upsertError } = await supabaseAdmin
        .from("cv_analyses")
        .upsert(
          {
            user_id: appUser.id,
            analysis_data: toDatabaseJson(analysis),
            generated_at: now.toISOString(),
            expires_at: expiresAt.toISOString(),
          },
          { onConflict: "user_id" }
        );

      if (upsertError) {
        // The analysis is already computed, so still return it. Log the
        // failure as an error so a cache that never saves is visible.
        console.error(
          "CV analyze: Supabase cache upsert failed:",
          upsertError.code,
          upsertError.message
        );
      }
    } else {
      console.error(
        "CV analyze: could not resolve app user, analysis not cached"
      );
    }

    /* ── 6. Respond ──────────────────────────────────────────── */
    const response: CVAnalyzeResponse = { analysis, cached: false };
    return NextResponse.json(response);
  } catch (err) {
    if (rateLimitCharged && rateLimitKey) {
      try {
        await refundCvRateLimit(rateLimitKey);
      } catch (refundError) {
        console.warn("CV analyze: rate-limit refund failed:", refundError);
      }
    }

    if (err instanceof GitHubAuthError) {
      return githubAuthErrorResponse();
    }
    const githubLimit = githubRateLimitResponse(err);
    if (githubLimit) return githubLimit;

    console.error("CV analyze error:", err);
    return NextResponse.json(
      {
        error:
          "Could not analyze your GitHub activity right now. Please try again in a minute.",
      },
      { status: 500 }
    );
  }
}
