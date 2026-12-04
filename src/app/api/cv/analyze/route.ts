import { toDatabaseJson } from "@/lib/database-json";
import { githubRateLimitResponse } from "@/lib/github-rate-limit";
import { githubRequest } from "@/lib/github-request";
import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import {
  upstashRateLimitFixedWindow,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import type {
  ContributionClassification,
  CVAnalyzeResponse,
} from "@/types/cv-types";

export const dynamic = "force-dynamic";

const WINDOW_MS = 60 * 60 * 1000; // 1 hour
const WINDOW_SECONDS = 60 * 60;
const MAX_REQUESTS = process.env.NODE_ENV === "development" ? 100 : 3;

const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: WINDOW_MS,
  pruneIntervalMs: WINDOW_MS,
  maxEntries: 10_000,
});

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
    throw new Error(`Failed to resolve GitHub login: ${res.status}`);
  }
  const data = (await res.json()) as { login: string };
  return data.login;
}

async function loadCachedAnalysis(
  userId: string
): Promise<ContributionClassification | null> {
  const { data, error } = await supabaseAdmin
    .from("cv_analyses")
    .select("analysis_data")
    .eq("user_id", userId)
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
    const analysis = await loadCachedAnalysis(session.githubId);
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

/**
 * POST /api/cv/analyze
 *
 * Fetches and classifies the authenticated user's GitHub contributions.
 * Returns a cached result when available (24 h TTL).
 */
export async function POST() {
  try {
    /* ── 1. Auth ─────────────────────────────────────────────── */
    const session = await getServerSession(authOptions);

    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.githubId;

    /* ── 2. Cache check ──────────────────────────────────────── */
    let cached: ContributionClassification | null = null;
    try {
      cached = await loadCachedAnalysis(userId);
    } catch (cacheError) {
      console.warn(
        "CV analyze cache check failed in POST, continuing with fresh analysis:",
        cacheError
      );
    }

    if (cached) {
      const response: CVAnalyzeResponse = { analysis: cached, cached: true };
      return NextResponse.json(response);
    }

    /* ── 3. Rate limiting (only fresh analyses count) ────────── */
    let rateLimitDenied = false;
    let retryAfterSeconds = WINDOW_SECONDS;

    if (getUpstashConfig()) {
      const result = await upstashRateLimitFixedWindow({
        key: `cv-analyze:${userId}`,
        limit: MAX_REQUESTS,
        windowSeconds: WINDOW_SECONDS,
      });
      if (!result.allowed) {
        rateLimitDenied = true;
        retryAfterSeconds = result.retryAfter ?? WINDOW_SECONDS;
      }
    } else {
      const result = memoryLimiter.check(`cv-analyze:${userId}`, MAX_REQUESTS);
      if (!result.allowed) {
        rateLimitDenied = true;
        retryAfterSeconds = Math.max(
          result.reset - Math.floor(Date.now() / 1000),
          1
        );
      }
    }

    if (rateLimitDenied) {
      return NextResponse.json(
        {
          error: `GitHub analysis is limited to ${MAX_REQUESTS} runs per hour. Try again in ${Math.ceil(retryAfterSeconds / 60)} min.`,
        },
        {
          status: 429,
          headers: {
            "Retry-After": String(retryAfterSeconds),
          },
        }
      );
    }

    /* ── 4. Resolve login & fetch contributions ───────────────── */
    const accessToken = session.accessToken as string;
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

    const { error: upsertError } = await supabaseAdmin
      .from("cv_analyses")
      .upsert(
        {
          user_id: userId,
          analysis_data: toDatabaseJson(analysis),
          generated_at: now.toISOString(),
          expires_at: expiresAt.toISOString(),
        },
        { onConflict: "user_id" }
      );

    if (upsertError) {
      // Log but don't fail — analysis is computed, just not cached.
      console.warn(
        "CV analyze: Supabase cache upsert failed (non-fatal):",
        upsertError.message
      );
    }

    /* ── 6. Respond ──────────────────────────────────────────── */
    const response: CVAnalyzeResponse = { analysis, cached: false };
    return NextResponse.json(response);
  } catch (err) {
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
