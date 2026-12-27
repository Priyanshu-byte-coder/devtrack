import { toDatabaseJson } from "@/lib/database-json";
import { checkAiQuota, refundAiQuota } from "@/lib/ai-quota";
import { githubRequest } from "@/lib/github-request";
import { isTemporaryFallback } from "@/lib/groq-response";
import { NextResponse } from "next/server";
import { getServerSession, type ServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { checkCvRateLimit } from "@/lib/cv/cv-rate-limit";
import { buildResumePrompts, type ResumePrompts } from "@/lib/cv/cv-prompts";
import type {
  ContributionClassification,
  CVGenerateRequest,
  CVGenerateResponse,
  ResumeContent,
  ResumeProfile,
} from "@/types/cv-types";

export const dynamic = "force-dynamic";

/** Fresh generations allowed per user per hour (shared limiter, see checkCvRateLimit). */
const MAX_REQUESTS = process.env.NODE_ENV === "development" ? 100 : 5;
/** `generateResumeContent` fires 4 parallel Groq requests (bullets, projects, summary, skills). */
const CV_AI_CALL_COUNT = 4;
/** Maximum allowed clock skew for client-provided analysis timestamps. */
const CLIENT_ANALYSIS_CLOCK_SKEW_MS = 60_000;
const CACHE_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
// Matches /api/personality and /api/ai-insights: a resume written while the
// preferred Groq model was briefly failing is cached only briefly so the
// primary model is retried soon after it recovers.
const FALLBACK_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

function isClassification(value: unknown): value is ContributionClassification {
  const v = value as ContributionClassification | null | undefined;
  return (
    !!v &&
    Array.isArray(v.repositoryAnalyses) &&
    Array.isArray(v.domains) &&
    !!v.techStack &&
    !!v.contributionScores
  );
}

/** Contact header for the resume; never fails the generation. */
async function fetchResumeProfile(
  session: ServerSession
): Promise<ResumeProfile> {
  const fallback: ResumeProfile = {
    name: session.user?.name ?? null,
    login: session.githubLogin ?? "",
    email: session.user?.email ?? null,
    location: null,
    website: null,
  };
  if (!session.accessToken) return fallback;

  try {
    const res = await githubRequest("https://api.github.com/user", {
      headers: {
        Authorization: `Bearer ${session.accessToken}`,
        Accept: "application/vnd.github+json",
      },
      cache: "no-store",
    });
    if (!res.ok) return fallback;
    const user = (await res.json()) as {
      login?: string;
      name?: string | null;
      email?: string | null;
      location?: string | null;
      blog?: string | null;
    };
    return {
      name: user.name || fallback.name,
      login: user.login || fallback.login,
      email: user.email || fallback.email,
      location: user.location || null,
      website: user.blog || null,
    };
  } catch {
    return fallback;
  }
}

/**
 * POST /api/cv/generate
 *
 * Generates role-tailored resume content from a previously cached analysis.
 * Request body: `{ role: string, regenerate?: boolean }`
 */
export async function POST(request: Request) {
  try {
    /* ── 1. Auth ─────────────────────────────────────────────── */
    const session = await getServerSession(authOptions);

    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const userId = session.githubId;
    // cv_analyses / cv_generated_content.user_id reference users(id), so the
    // cache is keyed by the app user id, not the GitHub id.
    const appUser = await resolveAppUser(session.githubId, session.githubLogin);
    if (!appUser) {
      return NextResponse.json(
        {
          error:
            "Could not generate the resume right now. Please try again in a minute.",
        },
        { status: 500 }
      );
    }

    /* ── 2. Parse request body ───────────────────────────────── */
    const body = ((await request.json().catch(() => ({}))) ??
      {}) as CVGenerateRequest;
    const role =
      typeof body.role === "string" ? body.role.trim().slice(0, 80) : undefined;
    const regenerate = body.regenerate === true;
    if (!role) {
      return NextResponse.json(
        { error: "Missing required field: role" },
        { status: 400 }
      );
    }

    /* ── 3. Load cached analysis ─────────────────────────────── */
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const { data: analysisRow } = await supabaseAdmin
      .from("cv_analyses")
      .select("analysis_data, generated_at")
      .eq("user_id", appUser.id)
      .gte("expires_at", nowIso)
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // If the analysis could not be cached (the cache write is non-fatal), or
    // the client holds a fresher re-scan than the stored row, prefer the newer
    // valid analysis. Ignore client analyses stamped in the future beyond the
    // clock-skew allowance so they cannot override stored rows or invalidate
    // cached resumes.
    const cachedAnalysis =
      (analysisRow?.analysis_data as unknown as
        ContributionClassification | undefined) ?? null;
    const rawClientAnalysis = isClassification(body.analysis)
      ? body.analysis
      : null;
    const rawClientAnalysisAt =
      rawClientAnalysis && typeof rawClientAnalysis.generatedAt === "string"
        ? Date.parse(rawClientAnalysis.generatedAt)
        : NaN;
    const isFutureClientAnalysis =
      Number.isFinite(rawClientAnalysisAt) &&
      rawClientAnalysisAt > nowMs + CLIENT_ANALYSIS_CLOCK_SKEW_MS;
    const clientAnalysis = isFutureClientAnalysis ? null : rawClientAnalysis;

    const dbAnalysisAt = cachedAnalysis
      ? Date.parse(
          (analysisRow as { generated_at?: string | null } | null)
            ?.generated_at ?? ""
        )
      : NaN;
    const clientAnalysisAt = clientAnalysis ? rawClientAnalysisAt : NaN;

    const useClientAnalysis =
      clientAnalysis !== null &&
      (!cachedAnalysis ||
        (Number.isFinite(clientAnalysisAt) &&
          (!Number.isFinite(dbAnalysisAt) || clientAnalysisAt > dbAnalysisAt)));
    const analysis = useClientAnalysis ? clientAnalysis : cachedAnalysis;

    if (!analysis) {
      return NextResponse.json(
        {
          error:
            "Analyze your GitHub activity first, then generate the resume.",
        },
        { status: 404 }
      );
    }

    const latestAnalysisAt = useClientAnalysis
      ? clientAnalysisAt
      : dbAnalysisAt;

    /* ── 4. Check for cached generation for this role ────────── */
    const { data: cachedContent } = await supabaseAdmin
      .from("cv_generated_content")
      .select("content, generated_at")
      .eq("user_id", appUser.id)
      .eq("role", role)
      .gte("expires_at", nowIso)
      .limit(1)
      .maybeSingle();

    if (cachedContent && !regenerate) {
      // A rescan can finish while the AI is writing a resume from an older
      // scan. Only legacy rows need to fall back to the completion time.
      const { sourceAnalysisAt, ...cached } =
        cachedContent.content as unknown as ResumeContent & {
          sourceAnalysisAt?: number | null;
        };
      const evidenceAt =
        sourceAnalysisAt ?? Date.parse(cachedContent.generated_at);
      const isStaleAgainstAnalysis =
        Number.isFinite(latestAnalysisAt) && evidenceAt < latestAnalysisAt;
      if (!isStaleAgainstAnalysis) {
        const response: CVGenerateResponse = {
          content: cached.profile
            ? cached
            : { ...cached, profile: await fetchResumeProfile(session) },
          cached: true,
        };
        return NextResponse.json(response);
      }
    }

    /* ── 5. Build the prompts before anything is charged ────── */
    // The client copy of the analysis is only shape-checked, so a prompt
    // builder can throw on it. Building all four prompts here keeps a
    // malformed payload from costing the user a generation (#4351).
    let prompts: ResumePrompts;
    try {
      prompts = buildResumePrompts(analysis, role);
    } catch (err) {
      // A cached analysis is trusted input: failing on it is a server bug,
      // so let the outer handler report it as a 500.
      if (!useClientAnalysis) throw err;
      console.warn("CV generate: unusable client analysis:", err);
      return NextResponse.json(
        {
          error:
            "That analysis is incomplete. Re-analyze your GitHub activity, then generate the resume.",
        },
        { status: 400 }
      );
    }

    /* ── 6. Rate limiting (only real generations count) ─────── */
    const retryAfter = await checkCvRateLimit(
      `cv-generate:${userId}`,
      MAX_REQUESTS
    );

    if (retryAfter !== null) {
      return NextResponse.json(
        {
          error: `You can generate ${MAX_REQUESTS} resumes per hour. Try again in ${Math.ceil(retryAfter / 60)} min.`,
        },
        {
          status: 429,
          headers: { "Retry-After": String(retryAfter) },
        }
      );
    }

    /* ── 7. Shared AI quota & generate resume content ─────────── */
    let quotaDenied = false;
    let chargedCalls = 0;
    let answeredCalls = 0;
    if (process.env.GROQ_API_KEY) {
      const quota = await checkAiQuota(session.githubId, CV_AI_CALL_COUNT);
      if (quota) quotaDenied = true;
      else chargedCalls = CV_AI_CALL_COUNT;
    }

    const { generateResumeContent } = await import("@/lib/cv/cv-ai-generator");

    const [generated, profile] = await Promise.all([
      quotaDenied
        ? generateResumeContent(analysis, role, prompts, { useAi: false })
        : generateResumeContent(analysis, role, prompts, {
            onAnswer: () => {
              answeredCalls += 1;
            },
          }),
      fetchResumeProfile(session),
    ]);
    // Give back the units of calls Groq never answered (error, timeout, empty
    // reply) and of sections that needed no call. An answer that was rejected
    // later keeps its charge: Groq did the work.
    const unusedCalls = chargedCalls - answeredCalls;
    if (unusedCalls > 0) await refundAiQuota(session.githubId, unusedCalls);
    const content: ResumeContent = { ...generated, profile };

    /* ── 8. Cache in Supabase (skip 24h cache on fallback; keep temporary fallbacks briefly) ──── */
    if (generated.source !== "fallback") {
      const now = new Date();
      const ttl = isTemporaryFallback(generated)
        ? FALLBACK_CACHE_TTL_MS
        : CACHE_TTL_MS;
      const expiresAt = new Date(now.getTime() + ttl);

      const { error: cacheError } = await supabaseAdmin
        .from("cv_generated_content")
        .upsert(
          {
            user_id: appUser.id,
            role,
            content: toDatabaseJson({
              ...content,
              sourceAnalysisAt: latestAnalysisAt,
            }),
            generated_at: now.toISOString(),
            expires_at: expiresAt.toISOString(),
          },
          { onConflict: "user_id,role" }
        );
      if (cacheError) {
        // The resume is already generated, so still return it. Log the failure
        // as an error: without the cache every view is a new AI call.
        console.error(
          "CV generate: Supabase cache upsert failed:",
          cacheError.code,
          cacheError.message
        );
      }
    }

    /* ── 9. Respond ──────────────────────────────────────────── */
    const response: CVGenerateResponse = { content, cached: false };
    return NextResponse.json(response);
  } catch (err) {
    console.error("CV generate error:", err);
    return NextResponse.json(
      {
        error:
          "Could not generate the resume right now. Please try again in a minute.",
      },
      { status: 500 }
    );
  }
}
