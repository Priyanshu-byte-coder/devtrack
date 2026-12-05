/**
 * POST /api/cv/match-job
 *
 * Evaluates a pasted job description against the authenticated user's real
 * GitHub contribution footprint using the 3-stage hybrid pipeline:
 *   1. Prompt-injection-hardened JD requirement extraction
 *   2. Pure deterministic GitHub evidence matching & weighted fit scoring
 *   3. Grounded bullet/quest/pitch synthesis + deterministic faithfulness audit
 *
 * Security & Cost Controls:
 *  - Requires authenticated NextAuth session (401 otherwise)
 *  - Bounded request body reading (413 on oversized bodies)
 *  - Content-addressed Redis/memory cache checked BEFORE quota or rate limits
 *  - Enforces per-route Upstash/memory rate limit + shared checkAiQuota
 *  - Caches AI results for 24h and fallback results for 10m for fast recovery
 */

import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { checkAiQuota } from "@/lib/ai-quota";
import { cacheGet, cacheSet } from "@/lib/metrics-cache";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
import {
  getUpstashConfig,
  upstashRateLimitFixedWindow,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import {
  MAX_JD_CHARS,
  MIN_JD_CHARS,
  sanitizeJobDescription,
} from "@/lib/cv/jd-extractor";
import { matchJobDescription } from "@/lib/cv/jd-synthesizer";
import type { ContributionClassification } from "@/types/cv-types";
import type {
  CVJobMatchRequest,
  CVJobMatchResponse,
  JobMatchResult,
} from "@/types/cv-job-match";

export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 256 * 1024; // 256 KiB (accommodates optional analysis fallback)
const MAX_RAW_JD_LENGTH = MAX_JD_CHARS * 2;
const RATE_LIMIT_WINDOW_SECONDS = 60 * 60; // 1 hour
const RATE_LIMIT_MAX = process.env.NODE_ENV === "development" ? 100 : 10;
const AI_CACHE_TTL_SECONDS = 24 * 60 * 60; // 24 hours
const FALLBACK_CACHE_TTL_SECONDS = 10 * 60; // 10 minutes

const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: RATE_LIMIT_WINDOW_SECONDS * 1000,
  pruneIntervalMs: RATE_LIMIT_WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

function isValidClassification(
  value: unknown
): value is ContributionClassification {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Partial<ContributionClassification>;
  return (
    Array.isArray(v.repositoryAnalyses) &&
    v.repositoryAnalyses.length <= 100 &&
    Array.isArray(v.domains) &&
    !!v.techStack &&
    Array.isArray(v.techStack.languages) &&
    Array.isArray(v.techStack.frameworks) &&
    Array.isArray(v.techStack.tools) &&
    !!v.contributionScores &&
    typeof v.contributionScores.totalReposContributed === "number"
  );
}

function buildMatchCacheKey(
  userId: string,
  sanitizedJd: string,
  analysis: ContributionClassification
): string {
  const normalizedJd = sanitizedJd.toLowerCase().replace(/\s+/g, " ").trim();
  const repoDigest = analysis.repositoryAnalyses
    .slice(0, 20)
    .map((r) => `${r.nameWithOwner}:${r.prsMerged}:${r.totalAdditions}`)
    .join(",");
  const hash = createHash("sha256")
    .update(`${normalizedJd}|${analysis.generatedAt ?? ""}|${repoDigest}`)
    .digest("hex")
    .slice(0, 24);
  return `cv:job-match:v1:${userId}:${hash}`;
}

async function loadStoredAnalysis(
  githubId: string,
  githubLogin?: string
): Promise<ContributionClassification | null> {
  // Check by session.githubId (current cv_analyses key) first.
  const { data: byGithubId } = await supabaseAdmin
    .from("cv_analyses")
    .select("analysis_data")
    .eq("user_id", githubId)
    .order("generated_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (isValidClassification(byGithubId?.analysis_data)) {
    return byGithubId.analysis_data;
  }

  // Forward-compatible lookup by users.id UUID in case rows are keyed on users.id.
  const appUser = await resolveAppUser(githubId, githubLogin).catch(() => null);
  if (appUser?.id && appUser.id !== githubId) {
    const { data: byUserUuid } = await supabaseAdmin
      .from("cv_analyses")
      .select("analysis_data")
      .eq("user_id", appUser.id)
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (isValidClassification(byUserUuid?.analysis_data)) {
      return byUserUuid.analysis_data;
    }
  }

  return null;
}

async function checkRouteRateLimit(
  userId: string
): Promise<{ allowed: boolean; retryAfter: number }> {
  const key = `cv-job-match:${userId}`;
  if (getUpstashConfig()) {
    const res = await upstashRateLimitFixedWindow({
      key,
      limit: RATE_LIMIT_MAX,
      windowSeconds: RATE_LIMIT_WINDOW_SECONDS,
    });
    return {
      allowed: res.allowed,
      retryAfter: res.retryAfter ?? RATE_LIMIT_WINDOW_SECONDS,
    };
  }

  const res = memoryLimiter.check(key, RATE_LIMIT_MAX);
  return {
    allowed: res.allowed,
    retryAfter: Math.max(1, res.reset - Math.floor(Date.now() / 1000)),
  };
}

export async function POST(request: Request) {
  try {
    /* ── 1. Auth ─────────────────────────────────────────────────── */
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const userId = session.githubId;

    /* ── 2. Bounded JSON parse & input validation ────────────────── */
    let rawBody: string;
    try {
      rawBody = await readBoundedText(request, MAX_BODY_BYTES);
    } catch (err) {
      if (err instanceof RequestBodyTooLargeError) {
        return NextResponse.json(
          { error: "Request payload is too large." },
          { status: 413 }
        );
      }
      return NextResponse.json(
        { error: "Invalid request body." },
        { status: 400 }
      );
    }

    let parsedBody: unknown;
    try {
      parsedBody = JSON.parse(rawBody);
    } catch {
      return NextResponse.json(
        { error: "Request body must be valid JSON." },
        { status: 400 }
      );
    }

    if (
      !parsedBody ||
      typeof parsedBody !== "object" ||
      Array.isArray(parsedBody)
    ) {
      return NextResponse.json(
        { error: "Request body must be a JSON object." },
        { status: 400 }
      );
    }

    const body = parsedBody as Partial<CVJobMatchRequest>;
    if (typeof body.jobDescription !== "string") {
      return NextResponse.json(
        { error: "Missing required field: jobDescription" },
        { status: 400 }
      );
    }

    if (body.jobDescription.trim().length > MAX_RAW_JD_LENGTH) {
      return NextResponse.json(
        {
          error: `Job description is too long. Please keep it under ${MAX_JD_CHARS} characters.`,
        },
        { status: 400 }
      );
    }

    const sanitizedJd = sanitizeJobDescription(body.jobDescription);
    if (sanitizedJd.length < MIN_JD_CHARS) {
      return NextResponse.json(
        {
          error: `Please paste at least ${MIN_JD_CHARS} characters of the job posting so requirements can be matched.`,
        },
        { status: 400 }
      );
    }

    const regenerate = body.regenerate === true;

    /* ── 3. Load GitHub contribution analysis ────────────────────── */
    const storedAnalysis = await loadStoredAnalysis(
      userId,
      session.githubLogin
    ).catch(() => null);
    const analysis =
      storedAnalysis ??
      (isValidClassification(body.analysis) ? body.analysis : null);

    if (!analysis) {
      return NextResponse.json(
        {
          error:
            "Analyze your GitHub activity first, then match a job description.",
        },
        { status: 404 }
      );
    }

    /* ── 4. Content-addressed cache lookup (before quota/limits) ─── */
    const cacheKey = buildMatchCacheKey(userId, sanitizedJd, analysis);
    if (!regenerate) {
      const cached = await cacheGet<JobMatchResult>(cacheKey);
      if (cached) {
        const response: CVJobMatchResponse = {
          result: cached,
          cached: true,
        };
        return NextResponse.json(response);
      }
    }

    /* ── 5. Rate limit + shared AI quota ─────────────────────────── */
    const rate = await checkRouteRateLimit(userId);
    if (!rate.allowed) {
      return NextResponse.json(
        {
          error: `Job-match limit reached (${RATE_LIMIT_MAX} runs per hour). Try again later.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(rate.retryAfter) },
        }
      );
    }

    if (process.env.GROQ_API_KEY) {
      const quotaDenied = await checkAiQuota(userId);
      if (quotaDenied) return quotaDenied;
    }

    /* ── 6. Execute 3-stage match + faithfulness audit ───────────── */
    const result = await matchJobDescription(sanitizedJd, analysis);

    /* ── 7. Cache result (24h AI / 10m fallback) ─────────────────── */
    const ttl =
      result.verification.source === "ai"
        ? AI_CACHE_TTL_SECONDS
        : FALLBACK_CACHE_TTL_SECONDS;
    await cacheSet(cacheKey, result, ttl);

    const response: CVJobMatchResponse = { result, cached: false };
    return NextResponse.json(response);
  } catch (err) {
    console.error("[cv/match-job] unexpected error:", err);
    return NextResponse.json(
      {
        error:
          "Could not analyze job fit right now. Please try again in a minute.",
      },
      { status: 500 }
    );
  }
}
