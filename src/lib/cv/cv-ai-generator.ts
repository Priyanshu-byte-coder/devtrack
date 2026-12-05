import "server-only";
import { groqChatCompletion } from "@/lib/groq";

import type {
  ContributionClassification,
  TargetRole,
  ResumeContent,
  ResumeBulletPoint,
  ProjectDescription,
  SkillCategory,
  RepositoryAnalysis,
  TechItem,
} from "@/types/cv-types";

import {
  cvBulletPointPrompt,
  cvProjectDescriptionPrompt,
  cvProfessionalSummaryPrompt,
  cvSkillSummaryPrompt,
  domainLabel,
} from "@/lib/cv/cv-prompts";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const MAX_TOKENS = 2000;

/* ------------------------------------------------------------------ */
/*  Groq API helper                                                    */
/* ------------------------------------------------------------------ */

/**
 * Sends a prompt to the Groq API and returns the raw
 * text response. Returns an empty string on any failure so callers can
 * safely fall back to rule-based content.
 */
async function callGroqAPI(prompt: string): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    console.warn("GROQ_API_KEY is not set — skipping AI generation");
    return "";
  }

  try {
    const res = await groqChatCompletion(
      {
        max_tokens: MAX_TOKENS,
        messages: [{ role: "user", content: prompt }],
      },
      { signal: AbortSignal.timeout(15_000) }
    );

    if (!res.ok) {
      console.error("Groq API error", res.status, await res.text());
      return "";
    }

    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };

    return data.choices?.[0]?.message?.content?.trim() ?? "";
  } catch (err) {
    console.error(
      "Groq API call failed — falling back to rule-based content",
      err
    );
    return "";
  }
}

/* ------------------------------------------------------------------ */
/*  JSON parsing helpers                                               */
/* ------------------------------------------------------------------ */

/**
 * Safely parses a JSON string that may be wrapped in markdown fences.
 * Returns `null` on failure so callers can fall back.
 */
export function safeParseJSON<T>(raw: string): T | null {
  // Strip markdown code fences (```json ... ```) that LLMs sometimes add
  const cleaned = raw
    .replace(/^```(?:json)?\s*\n?/i, "")
    .replace(/\n?```\s*$/i, "")
    .trim();
  try {
    return JSON.parse(cleaned) as T;
  } catch {
    // Models often wrap the JSON in a sentence ("Here are the bullets: [...]").
    // Retry on the outermost array/object in the reply.
    const start = cleaned.search(/[[{]/);
    if (start === -1) return null;
    const close = cleaned[start] === "[" ? "]" : "}";
    const end = cleaned.lastIndexOf(close);
    if (end <= start) return null;
    try {
      return JSON.parse(cleaned.slice(start, end + 1)) as T;
    } catch {
      return null;
    }
  }
}

/** Removes "Here is a summary:" style preambles and wrapping quotes. */
export function cleanPlainText(raw: string): string {
  return raw
    .trim()
    .replace(/^```[a-z]*\s*|```$/gi, "")
    .trim()
    .replace(/^(?:sure[,!.]?\s*)?here(?:'s| is)[^:\n]*:\s*/i, "")
    .replace(
      /^\**(?:(?:professional|skills?) )?summary\**(?:\s*:\**\s*|[ \t]*\r?\n\s*|\s*$)/i,
      ""
    )
    .trim()
    .replace(/^["“]([\s\S]*)["”]$/, "$1")
    .trim();
}

/* ------------------------------------------------------------------ */
/*  Utility helpers                                                    */
/* ------------------------------------------------------------------ */

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/** Collect all known tech names from the classification into a Set. */
function buildKnownTechSet(
  classification: ContributionClassification
): Set<string> {
  const s = new Set<string>();
  const addItems = (items: TechItem[]) =>
    items.forEach((i) => s.add(i.name.toLowerCase()));
  addItems(classification.techStack.languages);
  addItems(classification.techStack.frameworks);
  addItems(classification.techStack.tools);
  return s;
}

function filterKnownTech(values: unknown, knownTech: Set<string>): string[] {
  if (!Array.isArray(values)) return [];
  return values.filter(
    (value): value is string =>
      typeof value === "string" && knownTech.has(value.toLowerCase())
  );
}

/** Collect all known repository names from the classification. */
function buildKnownRepoSet(
  classification: ContributionClassification
): Set<string> {
  const s = new Set<string>();
  for (const repo of classification.repositoryAnalyses) {
    s.add(repo.name.toLowerCase());
    s.add(repo.nameWithOwner.toLowerCase());
  }
  return s;
}

/**
 * Filters repository analyses to those most relevant for a target role,
 * sorted descending by relevance score.
 */
function filterReposForRole(
  classification: ContributionClassification,
  role: TargetRole
): RepositoryAnalysis[] {
  return [...classification.repositoryAnalyses]
    .map((repo) => ({
      repo,
      score: repo.relevanceByRole[role] ?? 0,
    }))
    .sort((a, b) => b.score - a.score)
    .map(({ repo }) => repo);
}

/* ------------------------------------------------------------------ */
/*  Hallucination-prevention validators                                */
/* ------------------------------------------------------------------ */

/**
 * Validates bullet points against the actual classification data.
 * Strips any technologies that don't appear in the real tech stack and
 * clamps confidence to 0-100.
 */
function validateBulletPoints(
  bullets: unknown[],
  classification: ContributionClassification
): ResumeBulletPoint[] {
  const knownTech = buildKnownTechSet(classification);
  const knownRepos = buildKnownRepoSet(classification);

  return bullets.flatMap((bullet) => {
    if (!isRecord(bullet) || typeof bullet.text !== "string") return [];
    const text = bullet.text.trim();
    if (!text) return [];

    const { repository, confidence } = bullet;
    const score =
      typeof confidence === "number" || typeof confidence === "string"
        ? Number(confidence)
        : NaN;

    return [
      {
        text,
        repository:
          typeof repository === "string" &&
          knownRepos.has(repository.toLowerCase())
            ? repository
            : (classification.repositoryAnalyses[0]?.name ?? "unknown"),
        confidence: Number.isFinite(score)
          ? Math.max(0, Math.min(100, score))
          : 50,
        technologies: filterKnownTech(bullet.technologies, knownTech),
      },
    ];
  });
}

/**
 * Validates project descriptions against actual classification data.
 * Ensures repository names match real repos and technologies are genuine.
 */
function validateProjectDescriptions(
  projects: unknown[],
  classification: ContributionClassification
): ProjectDescription[] {
  const knownTech = buildKnownTechSet(classification);
  const repoMap = new Map<string, RepositoryAnalysis>();
  for (const repo of classification.repositoryAnalyses) {
    repoMap.set(repo.name.toLowerCase(), repo);
    repoMap.set(repo.nameWithOwner.toLowerCase(), repo);
  }

  return projects.flatMap((project) => {
    if (!isRecord(project) || typeof project.description !== "string")
      return [];
    const description = project.description.trim();
    if (!description) return [];

    const { name, nameWithOwner, highlights } = project;
    const match =
      (typeof name === "string"
        ? repoMap.get(name.toLowerCase())
        : undefined) ??
      (typeof nameWithOwner === "string"
        ? repoMap.get(nameWithOwner.toLowerCase())
        : undefined);
    if (!match) return [];

    return [
      {
        name: match.name,
        nameWithOwner: match.nameWithOwner,
        url: match.url,
        description,
        highlights: Array.isArray(highlights)
          ? highlights.filter(
              (value) => typeof value === "string" && value.trim()
            )
          : [],
        technologies: filterKnownTech(project.technologies, knownTech),
      },
    ];
  });
}

/* ------------------------------------------------------------------ */
/*  Rule-based fallback generators                                     */
/* ------------------------------------------------------------------ */

/** Generates simple template-based bullet points when AI is unavailable. */
function fallbackBulletPoints(
  classification: ContributionClassification,
  role: TargetRole
): ResumeBulletPoint[] {
  const repos = filterReposForRole(classification, role).slice(0, 6);
  const { contributionScores } = classification;

  const bullets: ResumeBulletPoint[] = [];

  for (const repo of repos) {
    const langs = repo.languages.slice(0, 3).join(", ");
    const prs = repo.prsMerged;
    const adds = repo.totalAdditions;

    if (prs > 0) {
      bullets.push({
        text: `Contributed ${prs} merged pull request${prs > 1 ? "s" : ""} to ${repo.name}${adds > 0 ? `, adding ${adds.toLocaleString()} lines` : ""}${langs ? ` in ${langs}` : ""}.`,
        repository: repo.name,
        confidence: 90,
        technologies: repo.languages.slice(0, 3),
      });
    } else if (adds > 0) {
      bullets.push({
        text: `Developed features for ${repo.name} using ${langs}, contributing ${adds.toLocaleString()} lines of code.`,
        repository: repo.name,
        confidence: 80,
        technologies: repo.languages.slice(0, 3),
      });
    }
  }

  // Add an overall stats bullet if we have enough data
  if (contributionScores.totalPRsMerged > 0) {
    const avgSize =
      contributionScores.avgPRSize > 0
        ? ` with an average size of ${contributionScores.avgPRSize.toLocaleString()} changed lines`
        : "";
    bullets.push({
      text: `Merged ${contributionScores.totalPRsMerged} pull requests across ${contributionScores.totalReposContributed} repositories${avgSize}.`,
      repository: repos[0]?.name ?? "various",
      confidence: 95,
      technologies: contributionScores.topLanguages?.slice(0, 3) ?? [],
    });
  }

  return bullets;
}

/** Generates simple template-based project descriptions. */
function fallbackProjectDescriptions(
  classification: ContributionClassification,
  role: TargetRole
): ProjectDescription[] {
  return filterReposForRole(classification, role)
    .slice(0, 4)
    .map((repo) => ({
      name: repo.name,
      nameWithOwner: repo.nameWithOwner,
      url: repo.url,
      description:
        repo.description ??
        `A ${repo.complexity}-complexity project using ${repo.languages.slice(0, 3).join(", ")}.`,
      highlights: [
        repo.prsMerged > 0 ? `${repo.prsMerged} pull requests merged` : null,
        repo.totalAdditions > 0
          ? `${repo.totalAdditions.toLocaleString()} lines added`
          : null,
        repo.topics.length > 0
          ? `Topics: ${repo.topics.slice(0, 4).join(", ")}`
          : null,
      ].filter((h): h is string => h !== null),
      technologies: repo.languages.slice(0, 5),
    }));
}

/** Generates a simple professional summary from classification data. */
function fallbackProfessionalSummary(
  classification: ContributionClassification,
  role: TargetRole
): string {
  const { contributionScores, primaryDomain } = classification;
  const { totalCommits, totalPRsMerged, totalReposContributed, topLanguages } =
    contributionScores;
  const languages = (topLanguages ?? [])
    .map((language) => language.trim())
    .filter(Boolean)
    .slice(0, 3)
    .join(", ");
  return (
    `${role} with hands-on ${domainLabel(primaryDomain)} engineering experience. ` +
    `Contributed ${totalCommits} commit${totalCommits === 1 ? "" : "s"} and ` +
    `${totalPRsMerged} merged pull request${totalPRsMerged === 1 ? "" : "s"} ` +
    `across ${totalReposContributed} ${totalReposContributed === 1 ? "repository" : "repositories"}.` +
    (languages ? ` Proficient in ${languages}.` : "")
  );
}

type SkillSummary = { summary: string; skills: SkillCategory[] };

/** Generates a simple skill summary and categories from classification data. */
function fallbackSkillSummary(
  classification: ContributionClassification
): SkillSummary {
  const { techStack } = classification;

  const skills: SkillCategory[] = [];

  if (techStack.languages.length > 0) {
    skills.push({
      category: "Languages",
      skills: techStack.languages.map((t) => t.name),
    });
  }
  if (techStack.frameworks.length > 0) {
    skills.push({
      category: "Frameworks & Libraries",
      skills: techStack.frameworks.map((t) => t.name),
    });
  }
  if (techStack.tools.length > 0) {
    skills.push({
      category: "Tools & Platforms",
      skills: techStack.tools.map((t) => t.name),
    });
  }

  const allNames = skills.flatMap((c) => c.skills);
  const summary = allNames.length
    ? `Technical skills spanning ${allNames.length} ${allNames.length === 1 ? "technology" : "technologies"} including ${allNames.slice(0, 5).join(", ")}.`
    : "No technical skills detected from GitHub activity.";

  return { summary, skills };
}

/* ------------------------------------------------------------------ */
/*  AI-powered generators                                              */
/* ------------------------------------------------------------------ */

/**
 * Generates ATS-optimized resume bullet points for the target role
 * using the Groq API.
 */
async function generateBulletPoints(
  classification: ContributionClassification,
  role: TargetRole
): Promise<ResumeBulletPoint[] | null> {
  const prompt = cvBulletPointPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  if (!raw) {
    return null;
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    console.warn("Failed to parse bullet points from AI — using fallback");
    return null;
  }

  const validated = validateBulletPoints(parsed, classification);
  return validated.length > 0 ? validated : null;
}

/**
 * Generates rich project descriptions for the target role using the
 * Groq API.
 */
async function generateProjectDescriptions(
  classification: ContributionClassification,
  role: TargetRole
): Promise<ProjectDescription[] | null> {
  const prompt = cvProjectDescriptionPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  if (!raw) {
    return null;
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    console.warn(
      "Failed to parse project descriptions from AI — using fallback"
    );
    return null;
  }

  const validated = validateProjectDescriptions(parsed, classification);
  return validated.length > 0 ? validated : null;
}

/**
 * Generates a professional summary paragraph tailored to the target role
 * using the Groq API.
 */
async function generateProfessionalSummary(
  classification: ContributionClassification,
  role: TargetRole
): Promise<string | null> {
  const prompt = cvProfessionalSummaryPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  // The professional summary is plain text — no JSON parsing needed.
  // Basic sanity check: must be at least 50 characters.
  const summary = cleanPlainText(raw);
  return summary.length >= 50 ? summary : null;
}

/**
 * Generates a skills summary with categorised skill groups using the
 * Groq API.
 */
async function generateSkillSummary(
  classification: ContributionClassification,
  role: TargetRole
): Promise<SkillSummary | null> {
  const prompt = cvSkillSummaryPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  if (!raw) {
    return null;
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (
    !isRecord(parsed) ||
    typeof parsed.summary !== "string" ||
    !Array.isArray(parsed.skills) ||
    parsed.skills.length === 0
  ) {
    console.warn("Failed to parse skill summary from AI — using fallback");
    return null;
  }

  const summary = cleanPlainText(parsed.summary);
  if (!/[\p{L}\p{N}]/u.test(summary)) return null;

  const knownTech = buildKnownTechSet(classification);
  const skills = parsed.skills.flatMap((group: unknown) => {
    if (!isRecord(group) || typeof group.category !== "string") return [];
    const category = group.category.trim();
    const names = filterKnownTech(group.skills, knownTech);
    return category && names.length ? [{ category, skills: names }] : [];
  });

  return skills.length > 0 ? { summary, skills } : null;
}

/* ------------------------------------------------------------------ */
/*  Main orchestrator                                                  */
/* ------------------------------------------------------------------ */

/**
 * Generates a complete ATS-friendly `ResumeContent` object for the
 * given classification and target role. Calls Groq for
 * each section in parallel, validates outputs against real data to
 * prevent hallucinations, and falls back to rule-based templates when
 * the API is unavailable or returns unusable content.
 *
 * @param classification - The user's classified GitHub contributions.
 * @param role           - The target job role for the resume.
 * @returns A complete `ResumeContent` ready for rendering or export.
 */
export async function generateResumeContent(
  classification: ContributionClassification,
  role: TargetRole
): Promise<ResumeContent> {
  // Run all four generators in parallel for speed
  const [bulletPoints, projectDescriptions, professionalSummary, skillResult] =
    await Promise.all([
      generateBulletPoints(classification, role),
      generateProjectDescriptions(classification, role),
      generateProfessionalSummary(classification, role),
      generateSkillSummary(classification, role),
    ]);
  const { summary, skills } =
    skillResult ?? fallbackSkillSummary(classification);

  return {
    role,
    source:
      bulletPoints && projectDescriptions && professionalSummary && skillResult
        ? "ai"
        : "fallback",
    professionalSummary:
      professionalSummary ?? fallbackProfessionalSummary(classification, role),
    bulletPoints: bulletPoints ?? fallbackBulletPoints(classification, role),
    projectDescriptions:
      projectDescriptions ?? fallbackProjectDescriptions(classification, role),
    skillSummary: summary,
    skills,
    generatedAt: new Date().toISOString(),
  };
}
