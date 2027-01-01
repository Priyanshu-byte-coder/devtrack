import {
  loadInsightMetrics,
  InsightMetricsUnavailableError,
} from "@/lib/insight-metrics";
import { groqChatCompletion } from "@/lib/groq";
import {
  isTemporaryFallback,
  keepCompleteSentences,
  readGroqReply,
} from "@/lib/groq-response";
import {
  aiCacheKey,
  getOrGenerate,
  keepBriefly,
  showOnce,
} from "@/lib/ai-cache";
import { checkAiQuota, refundAiQuota } from "@/lib/ai-quota";
import { toDatabaseJson } from "@/lib/database-json";
import { NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  invalidAccountParamResponse,
  parseAccountParam,
} from "@/lib/account-param";
import { getAccountToken } from "@/lib/github-accounts";
import { cacheGet, cacheSet, metricsCacheKey } from "@/lib/metrics-cache";
import { weeklyProductivityPrompt } from "@/lib/ai-prompts";
import { aiMaxTokensFor, getAiLocaleFromRequest } from "@/lib/ai-language";
import {
  analyzePatterns,
  computeTrends,
  DeveloperMetrics,
} from "@/lib/ai-mentor";
import {
  upstashRateLimitFixedWindow,
  upstashRateLimitRefund,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";

const AI_INSIGHTS_LIMIT = 5;
const AI_INSIGHTS_WINDOW_SECONDS = 60 * 60; // 1 hour
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
// When the AI summary was attempted but failed (timeout, rate limit, bad
// response), cache the rule-based result only briefly so the user gets the
// AI summary on a later visit instead of being stuck without it for a day.
const FALLBACK_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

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
  activeDays90d?: number;
  totalActiveDays?: number;
}

interface RepoSummary {
  name: string;
  commits: number;
}

interface ReposApiResponse {
  repos?: RepoSummary[];
  sampledCommits?: number;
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
  const parsedAccount = parseAccountParam(searchParams.get("accountId"));
  if (!parsedAccount) {
    return invalidAccountParamResponse();
  }

  const targetAccountId = parsedAccount.accountId?.trim() || null;
  if (targetAccountId && /[\s/?#]/.test(targetAccountId)) {
    return invalidAccountParamResponse();
  }

  // Validate ownership of any linked single-account scope before reading cache
  // or touching rate limits so unowned/revoked accounts cannot read stale cache.
  if (targetAccountId && targetAccountId !== session.githubId) {
    const accountToken = await getAccountToken(userId, targetAccountId);
    if (!accountToken) {
      return NextResponse.json({ error: "Account not found" }, { status: 404 });
    }
  }

  const scopedAccountId = parsedAccount.isCombined
    ? "combined"
    : parsedAccount.orgName && targetAccountId
      ? `org:${targetAccountId}:${parsedAccount.orgName}`
      : targetAccountId && targetAccountId !== session.githubId
        ? targetAccountId
        : null;

  // The streak and the 90-day daily commit counts are calendar-day buckets,
  // so they have to be read on the developer's clock, not UTC. Same
  // precedence as the streak card and the personality report: a saved
  // non-UTC preference wins, then the browser's time zone. Resolve and
  // validate before cache lookups so invalid time zones fail 400 and cached
  // insights never cross time-zone boundaries.
  const { data: timezoneRow } = await supabaseAdmin
    .from("users")
    .select("timezone")
    .eq("id", userId)
    .maybeSingle();

  let timeZone: string;
  try {
    timeZone = resolveStreakTimeZone(
      timezoneRow?.timezone ?? null,
      searchParams.get("timezone")
    );
  } catch {
    return NextResponse.json({ error: "Invalid timezone" }, { status: 400 });
  }

  // The weekly summary is written in the user's UI language, so a summary
  // cached in another language (rows from before this field default to "en")
  // is regenerated rather than served; every insight type also checks timeZone
  // when present, while legacy rows without timeZone are accepted as-is until
  // they expire so non-UTC users are not regenerated on deploy.
  const locale = getAiLocaleFromRequest(request);
  const scopedCacheKey = scopedAccountId
    ? metricsCacheKey(userId, "insights", {
        type,
        accountId: scopedAccountId,
        timeZone,
        ...(type === "weekly_summary" ? { locale } : {}),
      })
    : null;

  // Check the cache before touching the rate-limit counter so that repeated
  // reads of already-generated insights never consume quota.
  // Primary (unscoped) insights use Supabase `ai_insights` (keyed uniquely on
  // `(user_id, insight_type)`), while linked/combined/org views use isolated
  // per-scope `metrics-cache` entries so accounts never overwrite or leak.
  if (scopedCacheKey) {
    const cachedScoped = await cacheGet<unknown>(scopedCacheKey);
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

    const cachedContent =
      cached?.content &&
      typeof cached.content === "object" &&
      !Array.isArray(cached.content)
        ? (cached.content as { locale?: unknown; timeZone?: unknown })
        : null;
    const cachedLocale =
      typeof cachedContent?.locale === "string" ? cachedContent.locale : "en";
    const cachedTimeZone =
      typeof cachedContent?.timeZone === "string"
        ? cachedContent.timeZone
        : null;

    if (
      cached &&
      (type !== "weekly_summary" || cachedLocale === locale) &&
      (cachedTimeZone === null || cachedTimeZone === timeZone)
    ) {
      return NextResponse.json({ data: cached.content, cached: true });
    }
  }

  // No valid cache — enforce the rate limit only when a fresh generation is needed.
  // Use Upstash Redis when configured (durable across serverless cold starts);
  // fall back to an in-memory limiter for local development without Redis.
  let rateLimitDenied = false;
  let retryAfterSeconds = AI_INSIGHTS_WINDOW_SECONDS;
  const rateLimitKey = `ai-insights:${userId}`;
  const usesUpstash = Boolean(getUpstashConfig());

  if (usesUpstash) {
    const result = await upstashRateLimitFixedWindow({
      key: rateLimitKey,
      limit: AI_INSIGHTS_LIMIT,
      windowSeconds: AI_INSIGHTS_WINDOW_SECONDS,
    });

    if (!result.allowed) {
      rateLimitDenied = true;
      retryAfterSeconds = result.retryAfter ?? AI_INSIGHTS_WINDOW_SECONDS;
    }
  } else {
    const result = memoryLimiter.check(rateLimitKey, AI_INSIGHTS_LIMIT);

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
    loaded = await loadInsightMetrics(request, { timeZone });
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
    // Our side couldn't load the metrics, so nothing was generated: give the
    // hourly unit back. Answers about the request itself (400, 401, 404) and
    // GitHub's own 429 keep it, so retrying them stays rate limited.
    if (status === 503) {
      if (usesUpstash)
        await upstashRateLimitRefund({
          key: rateLimitKey,
          windowSeconds: AI_INSIGHTS_WINDOW_SECONDS,
        });
      else memoryLimiter.refund(rateLimitKey);
    }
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
      // The 90-day count, to match the 90-day commits it is shown beside.
      activeDays: streakRaw.activeDays90d ?? streakRaw.totalActiveDays ?? 0,
    },
    repos: (reposRaw.repos ?? []).map((r) => ({
      name: r.name,
      commits: r.commits,
    })),
    totalRepoCommits: reposRaw.sampledCommits,
  };

  const now = new Date();
  const insights = analyzePatterns(metrics, now, timeZone);
  const trend = computeTrends(metrics, now, timeZone);

  let aiSummary: string | null = null;
  let aiEphemeral = false;
  const aiAttempted = type === "weekly_summary" && !!process.env.GROQ_API_KEY;

  if (aiAttempted) {
    const topRepoName = metrics.repos[0]?.name ?? null;
    const totalCommits = metrics.commits.reduce((s, d) => s + d.count, 0);
    const trendLabel = trend.noData
      ? "no commits in the last 90 days"
      : trend.fromZero
        ? "up from zero commits"
        : trend.direction === "up"
          ? `+${trend.percentage}%`
          : `-${trend.percentage}%`;

    const { system, data } = weeklyProductivityPrompt({
      activeDays: metrics.streak.activeDays,
      currentStreak: metrics.streak.current,
      totalCommits,
      prsMerged: metrics.prs.merged,
      prsOpen: metrics.prs.open,
      medianMergeTimeDays:
        metrics.prs.merged > 0 ? metrics.prs.avgMergeTimeDays : null,
      topRepoName,
      trendLabel,
      locale,
    });
    const groqRequest = {
      max_tokens: aiMaxTokensFor(locale, 300),
      // Instructions and untrusted metrics are sent as separate roles so a
      // crafted repository name cannot be read as an instruction.
      messages: [
        { role: "system" as const, content: system },
        { role: "user" as const, content: data },
      ],
    };

    const quotaUser = session.githubId;
    // Set when this request's quota check charged a unit, so a summary that
    // never arrives (Groq error, timeout, empty reply) can give it back.
    let charged = false;
    let answered = false;
    try {
      // Same numbers and language as the last summary (the row above
      // expired, but nothing moved): reuse it without a Groq call or any AI
      // quota. The quota is only checked when a call is needed.
      const answer = await getOrGenerate<string>({
        key: aiCacheKey("mentor-weekly-summary", groqRequest, userId),
        allowCall: async () => {
          const quota = await checkAiQuota(quotaUser);
          if (quota)
            console.warn(
              `[ai-insights] AI quota check returned ${quota.status} — falling back to rule-based summary`
            );
          charged = !quota;
          return !quota;
        },
        generate: async () => {
          const groqRes = await groqChatCompletion(groqRequest, {
            feature: "ai_mentor",
            signal: AbortSignal.timeout(15_000),
          });
          if (!groqRes.ok) {
            console.error(
              "Groq API error",
              groqRes.status,
              await groqRes.text()
            );
            return null;
          }
          const { content, truncated } = readGroqReply(
            await groqRes.json(),
            "ai-insights"
          );
          answered = content.trim() !== "";
          // A reply cut off at max_tokens is still shown, trimmed to whole
          // sentences, without storing it in the 7-day AI cache; the outer
          // cache keeps it briefly so repeated visits don't hammer Groq.
          if (truncated)
            return showOnce(keepCompleteSentences(content) || null);
          // One a stand-in model wrote while the preferred one was rate
          // limited is kept for 10 minutes only, in both caches.
          if (isTemporaryFallback(groqRes))
            return keepBriefly(content.trim() || null);
          return content.trim() || null;
        },
      });
      aiSummary = answer.value;
      aiEphemeral = Boolean(answer.ephemeral && answer.value !== null);
    } catch (err) {
      console.error("Groq API error — falling back to rule-based summary", err);
    }
    if (charged && !answered) await refundAiQuota(quotaUser);
  }

  const payload = {
    insights,
    trend,
    aiSummary,
    locale,
    timeZone,
    generatedAt: new Date().toISOString(),
  };

  const ttl =
    aiEphemeral || (aiAttempted && !aiSummary)
      ? FALLBACK_CACHE_TTL_MS
      : CACHE_TTL_MS;

  if (scopedCacheKey) {
    await cacheSet(scopedCacheKey, payload, Math.ceil(ttl / 1000));
  } else {
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttl);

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
