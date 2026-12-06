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
const GROQ_TIMEOUT_MS = 15_000;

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
      { signal: AbortSignal.timeout(GROQ_TIMEOUT_MS) }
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
    .replace(/^```[a-z]*\s*|```$/gi, "")
    .trim()
    .replace(/^(?:sure[,!.]?\s*)?here(?:'s| is)[^:\n]*:\s*/i, "")
    .replace(/^\**(?:professional )?summary\**:?\**\s*/i, "")
    .trim()
    .replace(/^["“]([\s\S]*)["”]$/, "$1")
    .trim();
}

/* ------------------------------------------------------------------ */
/*  Utility helpers                                                    */
/* ------------------------------------------------------------------ */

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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const NUMBER_WORDS = [
  "two",
  "three",
  "four",
  "five",
  "six",
  "seven",
  "eight",
  "nine",
  "ten",
  "eleven",
  "twelve",
] as const;

const NUMBER_WORD_RE = new RegExp(`\\b(${NUMBER_WORDS.join("|")})\\b`, "gi");
const VAGUE_SCALE_WORD_RE = /\b(hundreds?|thousands?|millions?|billions?)\b/i;
const DIGIT_NUMBER_RE = /(?<![a-zA-Z\d])\d[\d,]*(?:\.\d+)?/g;

function extractNumericValues(text: string): number[] {
  const digits = (text.match(DIGIT_NUMBER_RE) ?? []).map((n) =>
    Number(n.replace(/,/g, ""))
  );
  const words = (text.toLowerCase().match(NUMBER_WORD_RE) ?? [])
    .map((w) => NUMBER_WORDS.indexOf(w as (typeof NUMBER_WORDS)[number]) + 2)
    .filter((n) => n >= 2);
  return [...digits, ...words];
}

/**
 * Collects every number that legitimately appears in the user's GitHub
 * contribution classification so AI-generated prose can be checked against it.
 */
function buildSupportedNumbers(
  classification: ContributionClassification,
  options: { includeSkillMetadata?: boolean } = {}
): Set<number> {
  const s = new Set<number>();
  const add = (n: number) => {
    if (Number.isFinite(n)) s.add(n);
  };

  const { contributionScores, repositoryAnalyses, techStack, domains } =
    classification;
  add(contributionScores.totalPRsMerged);
  add(contributionScores.totalCommits);
  add(contributionScores.totalAdditions);
  add(contributionScores.totalDeletions);
  add(contributionScores.totalAdditions + contributionScores.totalDeletions);
  add(contributionScores.totalReposContributed);
  add(contributionScores.totalIssues);
  add(contributionScores.totalReviews);
  add(contributionScores.avgPRSize);

  for (const repo of repositoryAnalyses) {
    add(repo.prsMerged);
    add(repo.totalAdditions);
    add(repo.totalDeletions);
    add(repo.totalAdditions + repo.totalDeletions);
    if (repo.description) {
      extractNumericValues(repo.description).forEach(add);
    }
    if (repo.topics.length > 0) {
      extractNumericValues(repo.topics.join(" ")).forEach(add);
    }
  }

  if (options.includeSkillMetadata) {
    for (const item of [
      ...techStack.languages,
      ...techStack.frameworks,
      ...techStack.tools,
    ]) {
      add(item.occurrences);
    }

    for (const domain of domains) {
      add(domain.score);
    }
  }

  return s;
}

/**
 * Collects repo names, URLs, and tech names that contain digits so version
 * numbers or numbered repo names (e.g. "Python 3", "2048-game") are not
 * treated as fabricated metrics.
 */
function buildIgnoredIdentifiers(
  classification: ContributionClassification
): string[] {
  const ids = new Set<string>();
  const addIfHasDigit = (value: string | null | undefined) => {
    if (value && /\d/.test(value)) {
      ids.add(value);
    }
  };

  for (const repo of classification.repositoryAnalyses) {
    addIfHasDigit(repo.nameWithOwner);
    addIfHasDigit(repo.name);
    addIfHasDigit(repo.url);
    repo.languages.forEach(addIfHasDigit);
    repo.topics.forEach(addIfHasDigit);
  }

  for (const item of [
    ...classification.techStack.languages,
    ...classification.techStack.frameworks,
    ...classification.techStack.tools,
  ]) {
    addIfHasDigit(item.name);
  }

  return [...ids].sort((a, b) => b.length - a.length);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripIgnoredIdentifiers(text: string, ignored: string[]): string {
  let result = text;
  for (const id of ignored) {
    result = result.replace(new RegExp(escapeRegExp(id), "gi"), " ");
  }
  return result;
}

/**
 * Returns true if `text` contains any numeric claim or vague scale word
 * (e.g. "40%", "10,000 users", "5+ years", "thousands") not backed by
 * `supportedNumbers`.
 */
export function hasUnsupportedNumbers(
  text: string,
  classification: ContributionClassification,
  supportedNumbers: Set<number> = buildSupportedNumbers(classification),
  ignoredIdentifiers: string[] = buildIgnoredIdentifiers(classification)
): boolean {
  const stripped = stripIgnoredIdentifiers(text, ignoredIdentifiers);
  if (VAGUE_SCALE_WORD_RE.test(stripped)) {
    return true;
  }
  for (const n of extractNumericValues(stripped)) {
    if (!supportedNumbers.has(n)) {
      return true;
    }
  }
  return false;
}

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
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
  const supportedNumbers = buildSupportedNumbers(classification);
  const ignoredIdentifiers = buildIgnoredIdentifiers(classification);

  return bullets.flatMap((candidate) => {
    if (
      !isRecord(candidate) ||
      typeof candidate.text !== "string" ||
      candidate.text.trim().length === 0
    ) {
      return [];
    }

    const repository =
      typeof candidate.repository === "string"
        ? candidate.repository.trim()
        : "";
    if (!knownRepos.has(repository.toLowerCase())) {
      return [];
    }

    const text = candidate.text.trim();
    if (
      hasUnsupportedNumbers(
        text,
        classification,
        supportedNumbers,
        ignoredIdentifiers
      )
    ) {
      return [];
    }

    return [
      {
        text,
        repository,
        confidence: Math.max(
          0,
          Math.min(100, Number(candidate.confidence) || 50)
        ),
        technologies: stringArray(candidate.technologies).filter((technology) =>
          knownTech.has(technology.toLowerCase())
        ),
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
  const supportedNumbers = buildSupportedNumbers(classification);
  const ignoredIdentifiers = buildIgnoredIdentifiers(classification);
  const repoMap = new Map<string, RepositoryAnalysis>();
  for (const repo of classification.repositoryAnalyses) {
    repoMap.set(repo.name.toLowerCase(), repo);
    repoMap.set(repo.nameWithOwner.toLowerCase(), repo);
  }

  return projects.flatMap((candidate) => {
    if (!isRecord(candidate)) {
      return [];
    }

    const name = typeof candidate.name === "string" ? candidate.name : "";
    const nameWithOwner =
      typeof candidate.nameWithOwner === "string"
        ? candidate.nameWithOwner
        : "";
    const match =
      repoMap.get(name.toLowerCase()) ??
      repoMap.get(nameWithOwner.toLowerCase());

    if (!match) {
      return [];
    }

    const rawDescription =
      typeof candidate.description === "string"
        ? candidate.description.trim()
        : "";
    const description =
      rawDescription &&
      !hasUnsupportedNumbers(
        rawDescription,
        classification,
        supportedNumbers,
        ignoredIdentifiers
      )
        ? rawDescription
        : (match.description ?? "");

    return [
      {
        name: match.name,
        nameWithOwner: match.nameWithOwner,
        url: match.url,
        description,
        highlights: stringArray(candidate.highlights).filter(
          (highlight) =>
            highlight.length > 0 &&
            !hasUnsupportedNumbers(
              highlight,
              classification,
              supportedNumbers,
              ignoredIdentifiers
            )
        ),
        technologies: stringArray(candidate.technologies).filter((technology) =>
          knownTech.has(technology.toLowerCase())
        ),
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
      technologies: contributionScores.topLanguages.slice(0, 3),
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
  const topLangs = contributionScores.topLanguages.slice(0, 3).join(", ");
  return (
    `${role} with hands-on ${domainLabel(primaryDomain)} engineering experience. ` +
    `Contributed ${contributionScores.totalCommits} commits and ${contributionScores.totalPRsMerged} merged pull requests ` +
    `across ${contributionScores.totalReposContributed} repositories.` +
    (topLangs ? ` Proficient in ${topLangs}.` : "")
  );
}

/** Generates a simple skill summary and categories from classification data. */
function fallbackSkillSummary(classification: ContributionClassification): {
  summary: string;
  skills: SkillCategory[];
} {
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
  const summary = `Technical skills spanning ${allNames.length} technologies including ${allNames.slice(0, 5).join(", ")}.`;

  return { summary, skills };
}

/* ------------------------------------------------------------------ */
/*  AI-powered generators                                              */
/* ------------------------------------------------------------------ */

interface GeneratedSection<T> {
  data: T;
  usedFallback: boolean;
}

/**
 * Generates ATS-optimized resume bullet points for the target role
 * using the Groq API.
 */
async function generateBulletPoints(
  classification: ContributionClassification,
  role: TargetRole
): Promise<GeneratedSection<ResumeBulletPoint[]>> {
  const prompt = cvBulletPointPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  if (!raw) {
    return {
      data: fallbackBulletPoints(classification, role),
      usedFallback: true,
    };
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
    console.warn("Failed to parse bullet points from AI — using fallback");
    return {
      data: fallbackBulletPoints(classification, role),
      usedFallback: true,
    };
  }

  const validated = validateBulletPoints(parsed, classification);
  return validated.length > 0
    ? { data: validated, usedFallback: false }
    : { data: fallbackBulletPoints(classification, role), usedFallback: true };
}

/**
 * Generates rich project descriptions for the target role using the
 * Groq API.
 */
async function generateProjectDescriptions(
  classification: ContributionClassification,
  role: TargetRole
): Promise<GeneratedSection<ProjectDescription[]>> {
  const prompt = cvProjectDescriptionPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  if (!raw) {
    return {
      data: fallbackProjectDescriptions(classification, role),
      usedFallback: true,
    };
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
    console.warn(
      "Failed to parse project descriptions from AI — using fallback"
    );
    return {
      data: fallbackProjectDescriptions(classification, role),
      usedFallback: true,
    };
  }

  const validated = validateProjectDescriptions(parsed, classification);
  return validated.length > 0
    ? { data: validated, usedFallback: false }
    : {
        data: fallbackProjectDescriptions(classification, role),
        usedFallback: true,
      };
}

/**
 * Generates a professional summary paragraph tailored to the target role
 * using the Groq API.
 */
async function generateProfessionalSummary(
  classification: ContributionClassification,
  role: TargetRole
): Promise<GeneratedSection<string>> {
  const prompt = cvProfessionalSummaryPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  if (!raw) {
    return {
      data: fallbackProfessionalSummary(classification, role),
      usedFallback: true,
    };
  }

  // The professional summary is plain text — no JSON parsing needed.
  // Basic sanity check: must be at least 50 characters and contain no fabricated numbers.
  const summary = cleanPlainText(raw);
  if (summary.length < 50 || hasUnsupportedNumbers(summary, classification)) {
    return {
      data: fallbackProfessionalSummary(classification, role),
      usedFallback: true,
    };
  }

  return { data: summary, usedFallback: false };
}

/**
 * Generates a skills summary with categorised skill groups using the
 * Groq API.
 */
async function generateSkillSummary(
  classification: ContributionClassification,
  role: TargetRole
): Promise<GeneratedSection<{ summary: string; skills: SkillCategory[] }>> {
  const prompt = cvSkillSummaryPrompt(classification, role);
  const raw = await callGroqAPI(prompt);

  if (!raw) {
    return { data: fallbackSkillSummary(classification), usedFallback: true };
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (
    !isRecord(parsed) ||
    typeof parsed.summary !== "string" ||
    parsed.summary.trim().length === 0 ||
    !Array.isArray(parsed.skills) ||
    parsed.skills.length === 0
  ) {
    console.warn("Failed to parse skill summary from AI — using fallback");
    return { data: fallbackSkillSummary(classification), usedFallback: true };
  }

  // Filter each category's skills to only include known technologies
  const knownTech = buildKnownTechSet(classification);
  const validatedSkills: SkillCategory[] = parsed.skills.flatMap(
    (candidate) => {
      if (!isRecord(candidate) || typeof candidate.category !== "string") {
        return [];
      }

      const category = candidate.category.trim();
      const skills = stringArray(candidate.skills).filter((skill) =>
        knownTech.has(skill.toLowerCase())
      );

      return category && skills.length > 0 ? [{ category, skills }] : [];
    }
  );

  if (validatedSkills.length === 0) {
    return { data: fallbackSkillSummary(classification), usedFallback: true };
  }

  const cleanedSummary = cleanPlainText(parsed.summary);
  const skillSupportedNumbers = buildSupportedNumbers(classification, {
    includeSkillMetadata: true,
  });
  const summary =
    cleanedSummary.length > 0 &&
    !hasUnsupportedNumbers(
      cleanedSummary,
      classification,
      skillSupportedNumbers
    )
      ? cleanedSummary
      : fallbackSkillSummary(classification).summary;

  return { data: { summary, skills: validatedSkills }, usedFallback: false };
}

/* ------------------------------------------------------------------ */
/*  Main orchestrator                                                  */
/* ------------------------------------------------------------------ */

/**
 * Generates a complete ATS-friendly `ResumeContent` object for the
 * given classification and target role. Calls Groq (Llama 3.3 70B) for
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
  const [bulletResult, projectResult, summaryResult, skillResult] =
    await Promise.all([
      generateBulletPoints(classification, role),
      generateProjectDescriptions(classification, role),
      generateProfessionalSummary(classification, role),
      generateSkillSummary(classification, role),
    ]);

  const anyFallback =
    bulletResult.usedFallback ||
    projectResult.usedFallback ||
    summaryResult.usedFallback ||
    skillResult.usedFallback;

  return {
    role,
    professionalSummary: summaryResult.data,
    bulletPoints: bulletResult.data,
    projectDescriptions: projectResult.data,
    skillSummary: skillResult.data.summary,
    skills: skillResult.data.skills,
    generatedAt: new Date().toISOString(),
    source: anyFallback ? "fallback" : "ai",
  };
}
