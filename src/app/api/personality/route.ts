import { toDatabaseJson } from "@/lib/database-json";
import {
  loadInsightMetrics,
  InsightMetricsUnavailableError,
} from "@/lib/insight-metrics";
import { groqChatCompletion } from "@/lib/groq";
import { isTemporaryFallback, readGroqReply } from "@/lib/groq-response";
import { aiCacheKey, getOrGenerate, keepBriefly } from "@/lib/ai-cache";
import { aiMaxTokensFor, getAiLocaleFromRequest } from "@/lib/ai-language";
import { checkAiQuota, refundAiQuota } from "@/lib/ai-quota";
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
import { personalityReportPrompt } from "@/lib/ai-prompts";
import {
  computePersonalityDimensions,
  buildFallbackReport,
  hasEnoughActivityForPersonality,
  MIN_PERSONALITY_ACTIVE_DAYS,
  MIN_PERSONALITY_COMMITS,
  type PersonalityReport,
  type PersonalityInputMetrics,
} from "@/lib/personality-analysis";
import { parsePersonalityAiReport } from "@/lib/personality-ai-report";
import {
  upstashRateLimitFixedWindow,
  upstashRateLimitRefund,
  getUpstashConfig,
} from "@/lib/upstash-rest";
import { createMemoryFixedWindowRateLimiter } from "@/lib/rate-limit";
import { resolveStreakTimeZone } from "@/lib/streak-timezone";

const PERSONALITY_INSIGHT_TYPE = "personality";
const PERSONALITY_LIMIT = 5;
const PERSONALITY_WINDOW_SECONDS = 60 * 60; // 1 hour
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours, matches ai-insights
// Same budget as /api/ai-insights. Without it a hung Groq request holds the
// route open until the platform kills it, and the fallback report is never sent.
const GROQ_TIMEOUT_MS = 15_000;
// A templated report caused by a failed AI call, or one a stand-in model wrote
// while the preferred one was briefly unavailable, is cached only briefly, so
// the preferred model's report shows up on a later visit without the user
// forcing a refresh.
const FALLBACK_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// In-memory fallback used only when Upstash Redis is not configured.
const memoryLimiter = createMemoryFixedWindowRateLimiter({
  windowMs: PERSONALITY_WINDOW_SECONDS * 1000,
  pruneIntervalMs: PERSONALITY_WINDOW_SECONDS * 1000,
  maxEntries: 10_000,
});

export const dynamic = "force-dynamic";

interface TimeBlocksResponse {
  morning?: number;
  afternoon?: number;
  evening?: number;
  night?: number;
}

interface ContributionsApiResponse {
  data?: Record<string, number>;
  days?: number;
  timeBlocks?: TimeBlocksResponse;
  edgeHours?: { before9am: number; after9pm: number };
}

interface PRsApiResponse {
  open?: number;
  merged?: number;
  avgReviewHours?: number;
  summary?: {
    mergedExternal?: number;
    reviews?: { prsReviewed?: number; changesRequested?: number };
  };
}

interface StreakApiResponse {
  current?: number;
  longest?: number;
  totalActiveDays?: number;
  activeDays90d?: number;
}

interface RepoSummary {
  name: string;
  commits: number;
}

interface ReposApiResponse {
  repos?: RepoSummary[];
  totalRepos?: number;
  externalRepos?: number;
}

export async function GET(request: Request) {
  const session = await getServerSession(authOptions);

  if (!session?.githubId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Keyed on the application user UUID (not session.githubId) so cached
  // rows are removed via ON DELETE CASCADE when the account is deleted —
  // same rationale as /api/ai-insights (see migration fixing ai_insights
  // ownership for the history here).
  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const userId = user.id;
  const { searchParams } = new URL(request.url);
  const forceRefresh = searchParams.get("refresh") === "true";
  const locale = getAiLocaleFromRequest(request);

  const parsedAccount = parseAccountParam(searchParams.get("accountId"));
  if (!parsedAccount) {
    return invalidAccountParamResponse();
  }

  const targetAccountId = parsedAccount.accountId?.trim() || null;
  if (targetAccountId && /[\s/?#]/.test(targetAccountId)) {
    return invalidAccountParamResponse();
  }

  // Validate linked account ownership before any cache read or rate-limit use.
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

  // "Night Owl" / "Early Bird" are decided by the hour each commit was made,
  // so the hours have to be read on the developer's clock, not the server's.
  // Same precedence as the streak: a saved non-UTC preference wins, then the
  // browser's time zone. Resolve and validate before reading the cache so an
  // invalid time zone never gets a cached 200 and stale-timezone rows miss.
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

  const scopedCacheKey = scopedAccountId
    ? metricsCacheKey(userId, "insights", {
        type: "personality",
        accountId: scopedAccountId,
        locale,
        timeZone,
      })
    : null;

  // Check the cache before touching the rate-limit counter so repeated
  // reads of an already-generated report never consume quota.
  if (scopedCacheKey && !forceRefresh) {
    const cachedScoped = await cacheGet<unknown>(scopedCacheKey);
    const cachedContent =
      cachedScoped && typeof cachedScoped === "object" && !Array.isArray(cachedScoped)
        ? (cachedScoped as { locale?: unknown; timeZone?: unknown })
        : null;
    if (
      cachedScoped &&
      (typeof cachedContent?.locale !== "string" || cachedContent.locale === locale) &&
      (typeof cachedContent?.timeZone !== "string" || cachedContent.timeZone === timeZone)
    ) {
      return NextResponse.json({ data: cachedScoped, cached: true });
    }
  } else if (!scopedCacheKey && !forceRefresh) {
    const { data: cached } = await supabaseAdmin
      .from("ai_insights")
      .select("*")
      .eq("user_id", userId)
      .eq("insight_type", PERSONALITY_INSIGHT_TYPE)
      .gte("expires_at", new Date().toISOString())
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // Reports depend on both UI language and the developer's clock, so a row
    // cached under a different locale ("en" for legacy rows) or a different
    // time zone (legacy rows without timeZone are accepted until they expire)
    // is regenerated rather than served.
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
      cachedLocale === locale &&
      (cachedTimeZone === null || cachedTimeZone === timeZone)
    ) {
      return NextResponse.json({ data: cached.content, cached: true });
    }
  }

  // No valid cache (or refresh requested) — enforce the rate limit only
  // when a fresh generation is actually needed.
  let rateLimitDenied = false;
  let retryAfterSeconds = PERSONALITY_WINDOW_SECONDS;
  const rateLimitKey = `personality:${userId}`;
  const usesUpstash = Boolean(getUpstashConfig());

  if (usesUpstash) {
    const result = await upstashRateLimitFixedWindow({
      key: rateLimitKey,
      limit: PERSONALITY_LIMIT,
      windowSeconds: PERSONALITY_WINDOW_SECONDS,
    });
    if (!result.allowed) {
      rateLimitDenied = true;
      retryAfterSeconds = result.retryAfter ?? PERSONALITY_WINDOW_SECONDS;
    }
  } else {
    const result = memoryLimiter.check(rateLimitKey, PERSONALITY_LIMIT);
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
          windowSeconds: PERSONALITY_WINDOW_SECONDS,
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
            : "Complete metrics are unavailable; personality report was not generated";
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
  const totalCommits = commitsArray.reduce((s, d) => s + d.count, 0);

  const metrics: PersonalityInputMetrics = {
    timeBlocks: {
      morning: contributionsRaw.timeBlocks?.morning ?? 0,
      afternoon: contributionsRaw.timeBlocks?.afternoon ?? 0,
      evening: contributionsRaw.timeBlocks?.evening ?? 0,
      night: contributionsRaw.timeBlocks?.night ?? 0,
    },
    edgeHours: contributionsRaw.edgeHours,
    totalCommits,
    activeDays: streakRaw.totalActiveDays ?? 0,
    longestStreak: streakRaw.longest ?? 0,
    currentStreak: streakRaw.current ?? 0,
    prsMerged: prsRaw.merged ?? 0,
    prsOpen: prsRaw.open ?? 0,
    avgMergeTimeDays: (prsRaw.avgReviewHours ?? 0) / 24,
    externalPrsMerged: prsRaw.summary?.mergedExternal ?? 0,
    prsReviewed: prsRaw.summary?.reviews?.prsReviewed ?? 0,
    changesRequested: prsRaw.summary?.reviews?.changesRequested ?? 0,
    topRepoName: reposRaw.repos?.[0]?.name ?? null,
    // `repos` is only the top 6; totalRepos counts every repo committed to.
    repoCount: reposRaw.totalRepos ?? reposRaw.repos?.length ?? 0,
    // Repos the user doesn't own; their own repos say nothing about collaboration.
    externalRepoCount: reposRaw.externalRepos ?? 0,
    commitsByDay: commitsArray,
    // loadInsightMetrics requests /api/metrics/contributions?days=90
    windowDays: contributionsRaw.days ?? 90,
  };

  // With no or almost no commits every trait falls back to its default and the
  // report describes a "Steady Builder" who hasn't committed. Say so instead,
  // before spending AI quota or storing a report.
  if (!hasEnoughActivityForPersonality(metrics)) {
    return NextResponse.json({
      data: null,
      insufficientActivity: true,
      minimum: {
        commits: MIN_PERSONALITY_COMMITS,
        activeDays: MIN_PERSONALITY_ACTIVE_DAYS,
      },
      cached: false,
    });
  }

  const dimensions = computePersonalityDimensions(metrics);
  let report: PersonalityReport = {
    ...(await buildFallbackReport(
      dimensions,
      {
        longestStreak: metrics.longestStreak,
        prsMerged: metrics.prsMerged,
      },
      locale
    )),
    locale,
    timeZone,
  };
  // A stand-in model wrote the AI report, so the AI cache keeps it only
  // briefly: the 24h row does too.
  let aiEphemeral = false;

  if (process.env.GROQ_API_KEY) {
    const { system, data } = personalityReportPrompt({
      workingStyle: dimensions.workingStyle,
      commitPattern: dimensions.commitPattern,
      collaborationStyle: dimensions.collaborationStyle,
      perfectionismScore: dimensions.perfectionismScore,
      prsReviewed: metrics.prsReviewed ?? 0,
      changesRequested: metrics.changesRequested ?? 0,
      nightCommitPct: dimensions.nightCommitPct,
      morningCommitPct: dimensions.morningCommitPct,
      totalCommits: metrics.totalCommits,
      // Keep the full lookback for scoring, but match the prompt to its commits.
      activeDays: streakRaw.activeDays90d ?? metrics.activeDays,
      longestStreak: metrics.longestStreak,
      prsMerged: metrics.prsMerged,
      medianMergeTimeDays:
        metrics.prsMerged > 0 ? metrics.avgMergeTimeDays : null,
      topRepoName: metrics.topRepoName,
      repoCount: metrics.repoCount,
      locale,
    });

    const groqRequest = {
      max_tokens: aiMaxTokensFor(locale, 400),
      temperature: 0.8,
      // Instructions and untrusted metrics are sent as separate roles so a
      // crafted repository name cannot be read as an instruction.
      messages: [
        { role: "system" as const, content: system },
        { role: "user" as const, content: data },
      ],
    };

    const quotaUser = session.githubId;
    // A unit this request was charged is given back when Groq never answered
    // (error, timeout, empty reply). An answer that can't be used keeps the
    // charge: Groq did the work, and the global cap has to count it.
    let charged = false;
    let answered = false;
    try {
      // The 24h row above expired but the numbers didn't move: reuse the
      // last report instead of paying for it again, with no AI quota. The
      // language is part of the prompt, so each language keeps its own
      // report. "Regenerate" (refresh) always asks for a new take.
      const answer = await getOrGenerate({
        key: aiCacheKey("personality-report", groqRequest, userId),
        refresh: forceRefresh,
        allowCall: async () => {
          const quota = await checkAiQuota(quotaUser);
          if (quota)
            console.warn(
              `[personality] AI quota check returned ${quota.status} — falling back to rule-based report`
            );
          charged = !quota;
          return !quota;
        },
        generate: async () => {
          const groqRes = await groqChatCompletion(groqRequest, {
            signal: AbortSignal.timeout(GROQ_TIMEOUT_MS),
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
            "personality"
          );
          answered = content.trim() !== "";
          // Cut-off JSON can't be parsed; keep the rule-based report instead.
          // null is never stored, so a cut-off reply is asked for again.
          const parsed =
            content && !truncated ? parsePersonalityAiReport(content) : null;
          // A stand-in model wrote it while the preferred one was rate
          // limited: keep it for 10 minutes only.
          return isTemporaryFallback(groqRes) ? keepBriefly(parsed) : parsed;
        },
      });

      const parsed = answer.value;
      if (parsed) {
        aiEphemeral = Boolean(answer.ephemeral);
        report = {
          ...dimensions,
          ...parsed,
          source: "ai",
          locale,
          timeZone,
        } as PersonalityReport;
      }
    } catch (err) {
      console.error("Groq API error — falling back to rule-based report", err);
    }
    if (charged && !answered) await refundAiQuota(quotaUser);
  }

  const now = new Date();
  const aiFailed = !!process.env.GROQ_API_KEY && report.source !== "ai";
  const expiresAt = new Date(
    now.getTime() +
      (aiFailed || aiEphemeral ? FALLBACK_CACHE_TTL_MS : CACHE_TTL_MS)
  );

  if (scopedCacheKey) {
    await cacheSet(
      scopedCacheKey,
      report,
      Math.max(1, Math.ceil((expiresAt.getTime() - now.getTime()) / 1000))
    );
  } else {
    await supabaseAdmin.from("ai_insights").upsert(
      {
        user_id: userId,
        insight_type: PERSONALITY_INSIGHT_TYPE,
        content: toDatabaseJson(report),
        generated_at: now.toISOString(),
        expires_at: expiresAt.toISOString(),
      },
      { onConflict: "user_id,insight_type" }
    );
  }

  return NextResponse.json({ data: report, cached: false });
}
