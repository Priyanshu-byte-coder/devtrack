/**
 * jd-synthesizer.ts
 *
 * Orchestrates the 3-stage hybrid Job-Fit & Verifiable Evidence Engine:
 *   Stage 1: Structured JD extraction (Groq LLM + prompt-injection defense,
 *            with deterministic taxonomy fallback)
 *   Stage 2: Pure deterministic GitHub evidence matching & weighted scoring
 *   Stage 3: Grounded bullet/quest/pitch synthesis + deterministic faithfulness
 *            verification (rejects ungrounded numbers, invented repos/skills)
 */

import "server-only";
import { groqChatCompletion } from "@/lib/groq";
import type { ContributionClassification } from "@/types/cv-types";
import type {
  DeterministicJobMatch,
  ExtractedJobSpec,
  JobMatchResult,
} from "@/types/cv-job-match";
import {
  JD_EXTRACTION_SYSTEM_PROMPT,
  buildJdExtractionUserPrompt,
  extractJobSpecDeterministic,
  parseAndValidateExtractedJobSpec,
  parseLooseJson,
  sanitizeJobDescription,
} from "@/lib/cv/jd-extractor";
import { matchJobSpecToFootprint } from "@/lib/cv/jd-matcher";
import {
  type RawTailoredOutput,
  verifyTailoredOutput,
} from "@/lib/cv/jd-verifier";
import { domainLabel } from "@/lib/cv/domain-labels";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const GROQ_TIMEOUT_MS = 15_000;
const EXTRACTION_MAX_TOKENS = 700;
const SYNTHESIS_MAX_TOKENS = 1200;

/* ------------------------------------------------------------------ */
/*  Groq Transport Helper                                              */
/* ------------------------------------------------------------------ */

interface GroqCallResult {
  content: string | null;
  reason?: string;
}

async function callGroqStrict(
  messages: Array<{ role: "system" | "user"; content: string }>,
  maxTokens: number,
  temperature: number
): Promise<GroqCallResult> {
  if (!process.env.GROQ_API_KEY) {
    return { content: null, reason: "missing_api_key" };
  }

  try {
    const res = await groqChatCompletion(
      { messages, max_tokens: maxTokens, temperature },
      { signal: AbortSignal.timeout(GROQ_TIMEOUT_MS) }
    );

    if (!res.ok) {
      return { content: null, reason: `groq_http_${res.status}` };
    }

    const data = (await res.json()) as {
      choices?: Array<{
        finish_reason?: string | null;
        message?: { content?: string | null };
      }>;
    };

    const choice = data.choices?.[0];
    const content = choice?.message?.content?.trim() ?? "";

    // Reject outputs truncated at max_tokens so broken JSON isn't half-parsed.
    if (choice?.finish_reason === "length") {
      return { content: null, reason: "truncated_output" };
    }

    if (!content) {
      return { content: null, reason: "empty_response" };
    }

    return { content };
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === "TimeoutError" || err.name === "AbortError");
    return {
      content: null,
      reason: isTimeout ? "timeout" : "network_error",
    };
  }
}

/* ------------------------------------------------------------------ */
/*  Stage 3 Synthesis Prompt (Grounded Strictly in Match Matrix)       */
/* ------------------------------------------------------------------ */

const SYNTHESIS_SYSTEM_PROMPT = `You are a technical career strategist helping a software engineer tailor their resume to a specific job posting using ONLY verified GitHub evidence.

STRICT GROUNDING RULES:
- ONLY reference repositories, technologies, and numbers explicitly present in the VERIFIED EVIDENCE payload below.
- NEVER invent percentages, user counts, latency numbers, uptime figures, years of experience, or company outcomes.
- NEVER claim proof for any requirement marked "gap".
- Every tailored bullet MUST cite an exact repository name from VERIFIED_REPOS and requirementIds from PROVEN or PARTIAL requirements.
- Every gap quest MUST target an exact requirementId from GAPS or PARTIAL requirements.
- No HTML, no URLs, no markdown formatting inside JSON string values.
- Respond ONLY with valid JSON.`;

function buildSynthesisUserPrompt(
  classification: ContributionClassification,
  match: DeterministicJobMatch
): string {
  const verifiedPayload = {
    targetRole: match.jobSpec.roleTitle,
    seniority: match.jobSpec.seniority,
    fitScore: match.summary.fitScore,
    primaryDomain: domainLabel(classification.primaryDomain),
    contributionTotals: {
      totalPRsMerged: classification.contributionScores.totalPRsMerged,
      totalCommits: classification.contributionScores.totalCommits,
      totalReposContributed:
        classification.contributionScores.totalReposContributed,
      totalReviews: classification.contributionScores.totalReviews,
    },
    verifiedTechStack: [
      ...classification.techStack.languages.map((t) => t.name),
      ...classification.techStack.frameworks.map((t) => t.name),
      ...classification.techStack.tools.map((t) => t.name),
    ].slice(0, 25),
    requirementEvidence: match.requirementMatches.map((rm) => ({
      id: rm.requirement.id,
      label: rm.requirement.label,
      priority: rm.requirement.priority,
      status: rm.status,
      matchedTech: rm.matchedTech,
      evidenceRepos: rm.evidenceRepos.map((r) => r.name),
    })),
    verifiedRepos: match.rankedRepos.slice(0, 5).map((r) => ({
      name: r.name,
      description: r.description ?? "",
      languages: r.languages.slice(0, 5),
      prsMerged: r.prsMerged,
      totalAdditions: r.totalAdditions,
      complexity: r.complexity,
      matchedRequirementIds: r.matchedRequirementIds,
    })),
  };

  return `Using ONLY the verified GitHub evidence JSON below, return JSON matching this exact shape:
{
  "tailoredBullets": [
    {
      "text": "1-2 sentence ATS bullet starting with a strong action verb, citing ONLY numbers/tech present in the payload",
      "repository": "exact repo name from verifiedRepos",
      "requirementIds": ["req-1"],
      "technologies": ["exact tech names from verifiedTechStack"],
      "confidence": 90
    }
  ],
  "gapQuests": [
    {
      "requirementId": "req-id of a gap or partial requirement",
      "title": "concise project/PR quest title (max 80 chars)",
      "action": "concrete 1-sentence build or PR idea anchored to their existing stack/repo",
      "suggestedRepo": "exact repo name from verifiedRepos or null",
      "effort": "quick-pr" | "weekend-build" | "multi-day"
    }
  ],
  "applicationPitch": "2-3 concise sentences in implied first person (no 'I') pitching fit for the targetRole using ONLY proven repos and requirements."
}

Constraints:
- Produce 3 to 4 tailoredBullets covering the highest-relevance verifiedRepos.
- Produce up to 3 gapQuests for gap/partial requirements (empty array if all requirements are proven).
- Never cite numbers that do not appear verbatim in the JSON below.

VERIFIED EVIDENCE:
${JSON.stringify(verifiedPayload, null, 2)}`;
}

/* ------------------------------------------------------------------ */
/*  Main 3-Stage Orchestrator                                          */
/* ------------------------------------------------------------------ */

export async function matchJobDescription(
  rawJobDescription: string,
  classification: ContributionClassification
): Promise<JobMatchResult> {
  const sanitizedJd = sanitizeJobDescription(rawJobDescription);
  const deterministicSpec = extractJobSpecDeterministic(sanitizedJd);

  /* ── Stage 1: Extract structured JD requirements ────────────────── */
  let jobSpec: ExtractedJobSpec = deterministicSpec;
  let stage1Reason: string | undefined;

  const extractRes = await callGroqStrict(
    [
      { role: "system", content: JD_EXTRACTION_SYSTEM_PROMPT },
      { role: "user", content: buildJdExtractionUserPrompt(sanitizedJd) },
    ],
    EXTRACTION_MAX_TOKENS,
    0.1
  );

  if (extractRes.content) {
    const validated = parseAndValidateExtractedJobSpec(
      extractRes.content,
      sanitizedJd
    );
    if (validated) {
      jobSpec = validated;
    } else {
      stage1Reason = "invalid_extraction_json";
    }
  } else {
    stage1Reason = extractRes.reason;
  }

  /* ── Stage 2: Deterministic evidence matching & scoring ─────────── */
  const deterministicMatch = matchJobSpecToFootprint(jobSpec, classification);

  /* ── Stage 3: Grounded synthesis + faithfulness verification ────── */
  let rawSynthesis: RawTailoredOutput | null = null;
  let fallbackReason: string | undefined;

  if (!process.env.GROQ_API_KEY) {
    fallbackReason = "missing_api_key";
  } else if (stage1Reason && stage1Reason.startsWith("groq_http_429")) {
    // Avoid double-hitting Groq when already rate-limited in Stage 1.
    fallbackReason = stage1Reason;
  } else {
    const synthRes = await callGroqStrict(
      [
        { role: "system", content: SYNTHESIS_SYSTEM_PROMPT },
        {
          role: "user",
          content: buildSynthesisUserPrompt(classification, deterministicMatch),
        },
      ],
      SYNTHESIS_MAX_TOKENS,
      0.2
    );

    if (synthRes.content) {
      const parsed = parseLooseJson<RawTailoredOutput>(synthRes.content);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        rawSynthesis = parsed;
      } else {
        fallbackReason = "invalid_synthesis_json";
      }
    } else {
      fallbackReason = synthRes.reason;
    }
  }

  const verified = verifyTailoredOutput(
    rawSynthesis,
    classification,
    deterministicMatch,
    fallbackReason
  );

  return {
    jobSpec: deterministicMatch.jobSpec,
    summary: deterministicMatch.summary,
    requirementMatches: deterministicMatch.requirementMatches,
    rankedRepos: deterministicMatch.rankedRepos,
    tailoredBullets: verified.tailoredBullets,
    gapQuests: verified.gapQuests,
    applicationPitch: verified.applicationPitch,
    verification: verified.verification,
    generatedAt: new Date().toISOString(),
  };
}
