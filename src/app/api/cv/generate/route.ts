import { toDatabaseJson } from "@/lib/database-json";
import { checkAiQuota } from "@/lib/ai-quota";
import { defaultLocale } from "@/i18n/config";
import { getAiLocaleFromRequest } from "@/lib/ai-language";
import { githubRequest } from "@/lib/github-request";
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
    const { data: analysisRow } = await supabaseAdmin
      .from("cv_analyses")
      .select("analysis_data, generated_at")
      .eq("user_id", appUser.id)
      .order("generated_at", { ascending: false })
      .limit(1)
      .maybeSingle();

    // If the analysis could not be cached (the cache write is non-fatal),
    // fall back to the copy the client already holds.
    const cachedAnalysis = analysisRow?.analysis_data as unknown as
      ContributionClassification | undefined;
    const analysis =
      cachedAnalysis ??
      (isClassification(body.analysis) ? body.analysis : null);

    if (!analysis) {
      return NextResponse.json(
        {
          error:
            "Analyze your GitHub activity first, then generate the resume.",
        },
        { status: 404 }
      );
    }

    const dbAnalysisAt = Date.parse(
      (analysisRow as { generated_at?: string | null } | null)?.generated_at ??
        ""
    );
    const clientAnalysisAt = isClassification(body.analysis)
      ? Date.parse(body.analysis.generatedAt ?? "")
      : NaN;
    const latestAnalysisAt =
      Number.isFinite(dbAnalysisAt) && Number.isFinite(clientAnalysisAt)
        ? Math.max(dbAnalysisAt, clientAnalysisAt)
        : Number.isFinite(dbAnalysisAt)
          ? dbAnalysisAt
          : clientAnalysisAt;

    /* ── 4. Check for cached generation for this role ────────── */
    const { data: cachedContent } = await supabaseAdmin
      .from("cv_generated_content")
      .select("content, generated_at")
      .eq("user_id", appUser.id)
      .eq("role", role)
      .gte("expires_at", new Date().toISOString())
      .limit(1)
      .maybeSingle();

    const cachedGeneratedAt = Date.parse(
      (cachedContent as { generated_at?: string | null } | null)
        ?.generated_at ?? ""
    );
    const isStaleAgainstAnalysis =
      Number.isFinite(latestAnalysisAt) &&
      Number.isFinite(cachedGeneratedAt) &&
      cachedGeneratedAt < latestAnalysisAt;

    const locale = getAiLocaleFromRequest(request);

    if (cachedContent && !regenerate && !isStaleAgainstAnalysis) {
      const cached = cachedContent.content as unknown as ResumeContent;
      const cachedLocale =
        typeof cached.locale === "string" ? cached.locale : defaultLocale;
      if (cachedLocale === locale) {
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
      prompts =
        locale === defaultLocale
          ? buildResumePrompts(analysis, role)
          : buildResumePrompts(analysis, role, locale);
    } catch (err) {
      // A cached analysis is trusted input: failing on it is a server bug,
      // so let the outer handler report it as a 500.
      if (cachedAnalysis) throw err;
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
    if (process.env.GROQ_API_KEY) {
      const quota = await checkAiQuota(session.githubId, CV_AI_CALL_COUNT);
      if (quota) quotaDenied = true;
    }

    const { generateResumeContent } = await import("@/lib/cv/cv-ai-generator");

    const generateOptions =
      locale !== defaultLocale
        ? quotaDenied
          ? { useAi: false, locale }
          : { locale }
        : quotaDenied
          ? { useAi: false }
          : undefined;

    const [generated, profile] = await Promise.all([
      generateOptions
        ? generateResumeContent(analysis, role, prompts, generateOptions)
        : generateResumeContent(analysis, role, prompts),
      fetchResumeProfile(session),
    ]);
    const content: ResumeContent = {
      ...generated,
      profile,
      ...(locale !== defaultLocale ? { locale } : {}),
    };

    /* ── 8. Cache in Supabase (skip 24h cache on fallback) ──── */
    if (generated.source !== "fallback") {
      const now = new Date();
      const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      const { error: cacheError } = await supabaseAdmin
        .from("cv_generated_content")
        .upsert(
          {
            user_id: appUser.id,
            role,
            content: toDatabaseJson(content),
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
