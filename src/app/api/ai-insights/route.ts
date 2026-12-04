import {
  loadInsightMetrics,
  InsightMetricsUnavailableError,
} from "@/lib/insight-metrics";
import { groqChatCompletion } from "@/lib/groq";
import { checkAiQuota } from "@/lib/ai-quota";
import { toDatabaseJson } from "@/lib/database-json";
import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { getAccountToken } from "@/lib/github-accounts";
import { parseOrgAccountId } from "@/lib/github-orgs";
import { cacheGet, cacheSet, metricsCacheKey } from "@/lib/metrics-cache";
import { weeklyProductivityPrompt } from "@/lib/ai-prompts";
import {
  analyzePatterns,
  computeTrends,
  DeveloperMetrics,
} from "@/lib/ai-mentor";
import {
  upstashRateLimitFixedWindow,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";

const AI_INSIGHTS_LIMIT = 5;
const AI_INSIGHTS_WINDOW_SECONDS = 60 * 60; // 1 hour
const AI_INSIGHTS_CACHE_TTL_SECONDS = 24 * 60 * 60; // 24 hours

// In-memory fallback used only when Upstash Redis is not configured.
const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: AI_INSIGHTS_WINDOW_SECONDS * 1000,
  pruneIntervalMs: AI_INSIGHTS_WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

export const dynamic = "force-dynamic";

const VALID_INSIGHT_TYPES = new Set([
  "weekly_summary",
  "pattern",
  "recommendation",
] as const);

type InsightType = "weekly_summary" | "pattern" | "recommendation";

interface ContributionsApiResponse {
  data?: Record<string, number>;
  total?: number;
  days?: number;
}

interface PRsApiResponse {
  open?: number;
  merged?: number;
  avgReviewHours?: number;
}

interface StreakApiResponse {
  current?: number;
  longest?: number;
  totalActiveDays?: number;
}

interface RepoSummary {
  name: string;
  commits: number;
}

interface ReposApiResponse {
  repos?: RepoSummary[];
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Resolve the application user so that ai_insights rows are keyed on
  // users.id (a stable UUID with a foreign-key constraint) rather than on
  // session.githubId (a mutable external identifier with no FK). Using
  // users.id ensures rows are removed via ON DELETE CASCADE when the account
  // is deleted and prevents the orphaned-record scenario described in #1750.
  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const userId = user.id;

  const { searchParams } = new URL(request.url);
  const rawType = searchParams.get("type") ?? "weekly_summary";

  // Validate against the DB CHECK constraint allowlist so that an unrecognised
  // type fails with a clear 400 instead of a Supabase constraint-violation 500.
  if (!VALID_INSIGHT_TYPES.has(rawType as InsightType)) {
    return NextResponse.json(
      {
        error: `Invalid insight type. Must be one of: ${[
          ...VALID_INSIGHT_TYPES,
        ].join(", ")}`,
      },
      { status: 400 }
    );
  }

  const type = rawType as InsightType;
  const rawAccountId = searchParams.get("accountId")?.trim() || null;
  const parsedOrg = parseOrgAccountId(rawAccountId);
  if (parsedOrg.error) {
    return NextResponse.json({ error: parsedOrg.error }, { status: 400 });
  }

  // Validate ownership of any linked single-account scope before reading cache
  // or touching rate limits so unowned/revoked accounts cannot read stale cache.
  if (
    parsedOrg.accountId &&
    parsedOrg.accountId !== "combined" &&
    parsedOrg.accountId !== session.githubId
  ) {
    const accountToken = await getAccountToken(userId, parsedOrg.accountId);
    if (!accountToken) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }
  }

  const canonicalAccountId =
    parsedOrg.orgName && parsedOrg.accountId
      ? `org:${parsedOrg.accountId}:${parsedOrg.orgName}`
      : parsedOrg.accountId;

  // Only primary (unscoped) insights share the Supabase `ai_insights` row, whose
  // unique key is `(user_id, insight_type)`. Linked, combined, and org scopes use
  // an account-keyed cache entry so accounts never overwrite or leak each other.
  const scopedAccountId =
    canonicalAccountId && canonicalAccountId !== session.githubId
      ? canonicalAccountId
      : null;
  const scopedCacheKey = scopedAccountId
    ? metricsCacheKey(userId, "insights", {
        type,
        accountId: scopedAccountId,
      })
    : null;

  // Check the cache before touching the rate-limit counter so that repeated
  // reads of already-generated insights never consume quota.
  if (scopedCacheKey) {
    const cachedScoped = await cacheGet<unknown>(
      scopedCacheKey,
      AI_INSIGHTS_CACHE_TTL_SECONDS
    );
    if (cachedScoped) {
      return NextResponse.json({ data: cachedScoped, cached: true });
    }
  } else {
    const { data: cached } = await supabaseAdmin
      .from("ai_insights")
      .select("*")
      .eq("user_id", userId)
      .eq("insight_type", type)
      .gte("expires_at", new Date().toISOString())
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    if (cached) {
      return NextResponse.json({ data: cached.content, cached: true });
    }
  }

  // No valid cache — enforce the rate limit only when a fresh generation is needed.
  // Use Upstash Redis when configured (durable across serverless cold starts);
  // fall back to an in-memory limiter for local development without Redis.
  let rateLimitDenied = false;
  let retryAfterSeconds = AI_INSIGHTS_WINDOW_SECONDS;

  if (getUpstashConfig()) {
    const result = await upstashRateLimitFixedWindow({
      key: `ai-insights:${userId}`,
      limit: AI_INSIGHTS_LIMIT,
      windowSeconds: AI_INSIGHTS_WINDOW_SECONDS,
    });

    if (!result.allowed) {
      rateLimitDenied = true;
      retryAfterSeconds = result.retryAfter ?? AI_INSIGHTS_WINDOW_SECONDS;
    }
  } else {
    const result = memoryLimiter.check(
      `ai-insights:${userId}`,
      AI_INSIGHTS_LIMIT
    );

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
      { error: "Rate limit exceeded. Try again later." },
      {
        status: 429,
        headers: { "Retry-After": String(retryAfterSeconds) },
      }
    );
  }

  let loaded: Awaited<ReturnType<typeof loadInsightMetrics>>;
  try {
    loaded = await loadInsightMetrics(request);
  } catch (error) {
    const upstreamStatus =
      error instanceof InsightMetricsUnavailableError
        ? error.response?.status
        : undefined;
    const status =
      upstreamStatus === 400 ||
      upstreamStatus === 401 ||
      upstreamStatus === 404 ||
      upstreamStatus === 429
        ? upstreamStatus
        : 503;
    const retryAfter =
      error instanceof InsightMetricsUnavailableError
        ? (error.response?.headers?.get("retry-after") ?? null)
        : null;
    const errorMessage =
      status === 404
        ? "Account not found"
        : status === 401
          ? "Unauthorized"
          : status === 400
            ? "Invalid organization account ID"
            : "Complete metrics are unavailable; insights were not generated";
    return NextResponse.json(
      {
        error: errorMessage,
      },
      {
        status,
        ...(retryAfter ? { headers: { "Retry-After": retryAfter } } : {}),
      }
    );
  }
  const [contributionsRaw, prsRaw, streakRaw, reposRaw] = loaded as [
    ContributionsApiResponse,
    PRsApiResponse,
    StreakApiResponse,
    ReposApiResponse,
  ];

  const commitsByDay: Record<string, number> = contributionsRaw.data ?? {};
  const commitsArray = Object.entries(commitsByDay)
    .map(([date, count]) => ({ date, count }))
    .sort((a, b) => a.date.localeCompare(b.date));

  const metrics: DeveloperMetrics = {
    commits: commitsArray,
    prs: {
      merged: prsRaw.merged ?? 0,
      open: prsRaw.open ?? 0,
      avgMergeTimeDays: (prsRaw.avgReviewHours ?? 0) / 24,
    },
    streak: {
      current: streakRaw.current ?? 0,
      longest: streakRaw.longest ?? 0,
      activeDays: streakRaw.totalActiveDays ?? 0,
    },
    repos: (reposRaw.repos ?? []).map((r) => ({
      name: r.name,
      commits: r.commits,
    })),
  };

  const insights = analyzePatterns(metrics);
  const trend = computeTrends(metrics);

  let aiSummary: string | null = null;

  if (type === "weekly_summary" && process.env.GROQ_API_KEY) {
    const quota = await checkAiQuota(session.githubId);
    if (quota) return quota;
    try {
      const topRepoName = metrics.repos[0]?.name ?? "unknown";
      const totalCommits = metrics.commits.reduce((s, d) => s + d.count, 0);
      const trendLabel =
        trend.direction === "up"
          ? `+${trend.percentage}%`
          : `-${trend.percentage}%`;

      const prompt = weeklyProductivityPrompt({
        activeDays: metrics.streak.activeDays,
        currentStreak: metrics.streak.current,
        totalCommits,
        prsMerged: metrics.prs.merged,
        prsOpen: metrics.prs.open,
        avgMergeTimeDays: metrics.prs.avgMergeTimeDays,
        topRepoName,
        trendLabel,
      });

      const groqRes = await groqChatCompletion(
        { max_tokens: 300, messages: [{ role: "user", content: prompt }] },
        { signal: AbortSignal.timeout(15_000) }
      );

      if (groqRes.ok) {
        const groqData = (await groqRes.json()) as {
          choices?: Array<{ message?: { content?: string } }>;
        };
        aiSummary = groqData.choices?.[0]?.message?.content ?? null;
      } else {
        console.error("Groq API error", groqRes.status, await groqRes.text());
      }
    } catch (err) {
      console.error("Groq API error — falling back to rule-based summary", err);
    }
  }

  const payload = {
    insights,
    trend,
    aiSummary,
    generatedAt: new Date().toISOString(),
  };

  if (scopedCacheKey) {
    await cacheSet(scopedCacheKey, payload, AI_INSIGHTS_CACHE_TTL_SECONDS);
  } else {
    const now = new Date();
    const expiresAt = new Date(
      now.getTime() + AI_INSIGHTS_CACHE_TTL_SECONDS * 1000
    );

    await supabaseAdmin.from("ai_insights").upsert(
      {
        user_id: userId,
        insight_type: type,
        content: toDatabaseJson(payload),
        generated_at: now.toISOString(),
        expires_at: expiresAt.toISOString(),
      },
      { onConflict: "user_id,insight_type" }
    );
  }

  return NextResponse.json({ data: payload, cached: false });
}
