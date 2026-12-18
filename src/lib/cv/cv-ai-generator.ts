import { aiLanguageInstruction, aiMaxTokensFor } from "@/lib/ai-language";
import { defaultLocale, type AppLocale } from "@/i18n/config";
import "server-only";
import { groqChatCompletion } from "@/lib/groq";
import { keepCompleteSentences, readGroqReply } from "@/lib/groq-response";
import { extractJson } from "@/lib/llm-json";
import { rankRepositoriesForRole } from "@/lib/cv/cv-repository-ranking";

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
  buildResumePrompts,
  domainLabel,
  type ResumePrompts,
} from "@/lib/cv/cv-prompts";
import {
  buildGroundingFacts,
  findUngroundedClaims,
  type GroundingFacts,
} from "@/lib/cv/cv-grounding";
import {
  buildQualitativeFacts,
  findUnsupportedQualitativeClaims,
  type QualitativeFacts,
} from "@/lib/cv/cv-qualitative-grounding";

/* ------------------------------------------------------------------ */
/*  Constants                                                          */
/* ------------------------------------------------------------------ */

const MAX_TOKENS = 2000;
const GROQ_TIMEOUT_MS = 15_000;

/** Matches the "max 4" the project prompt asks for and the fallback's limit. */
const MAX_PROJECT_DESCRIPTIONS = 4;

/* ------------------------------------------------------------------ */
/*  Groq API helper                                                    */
/* ------------------------------------------------------------------ */

/**
 * Sends a prompt to the Groq API and returns the raw text response.
 * Returns an empty string on any failure (or when a JSON response is cut off
 * at max_tokens) so callers can safely fall back to rule-based content.
 * `onAnswer` runs when Groq sent back any content, usable or not.
 */
async function callGroqAPI(
  prompt: string,
  options: { locale: AppLocale; plainText?: boolean; onAnswer?: () => void }
): Promise<string> {
  const apiKey = process.env.GROQ_API_KEY;
  if (!apiKey) {
    console.warn("GROQ_API_KEY is not set — skipping AI generation");
    return "";
  }

  try {
    const res = await groqChatCompletion(
      {
        max_tokens: aiMaxTokensFor(options.locale, MAX_TOKENS),
        messages: [
          {
            role: "user",
            content:
              options.locale === defaultLocale
                ? prompt
                : [
                    prompt,
                    aiLanguageInstruction(options.locale),
                    "Keep the requested JSON keys and identifiers unchanged.",
                  ].join("\n"),
          },
        ],
      },
      { signal: AbortSignal.timeout(GROQ_TIMEOUT_MS) }
    );

    if (!res.ok) {
      console.error("Groq API error", res.status, await res.text());
      return "";
    }

    const { content, truncated } = readGroqReply(await res.json(), "cv");
    if (content.trim()) options.onAnswer?.();
    if (truncated) {
      return options.plainText ? keepCompleteSentences(content) : "";
    }

    return content.trim();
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
 * Safely parses a JSON string that may be wrapped in markdown fences or
 * conversational prose. Returns `null` on failure so callers can fall back.
 */
export function safeParseJSON<T>(raw: string): T | null {
  return extractJson<T>(raw);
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

/** "1 commit", "2 commits"; pass the plural when it isn't word + "s". */
function count(n: number, word: string, plural = `${word}s`): string {
  return `${n} ${n === 1 ? word : plural}`;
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

function stringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Lower-cased technologies a repository has evidence for. Analyses cached
 * before `technologies` existed fall back to languages and topics.
 */
function repoTechSet(repo: RepositoryAnalysis): Set<string> {
  return new Set(
    (repo.technologies ?? [...repo.languages, ...repo.topics]).map((t) =>
      t.toLowerCase()
    )
  );
}

/**
 * Resolves a model-supplied repository name. A full owner/name must match
 * exactly; a short name resolves only when exactly one repository has it.
 */
function resolveRepo(
  classification: ContributionClassification,
  name: string
): RepositoryAnalysis | null {
  const key = name.trim().toLowerCase();
  if (!key) return null;
  const repos = classification.repositoryAnalyses;
  const full = repos.find((r) => r.nameWithOwner.toLowerCase() === key);
  if (full) return full;
  if (key.includes("/")) return null;
  const byName = repos.filter((r) => r.name.toLowerCase() === key);
  return byName.length === 1 ? byName[0] : null;
}

/** Keeps technologies detected for the profile AND evidenced in this repository. */
function filterToRepo(
  technologies: string[] | undefined,
  repo: RepositoryAnalysis | null,
  knownTech: Set<string>
): string[] {
  if (!repo) return [];
  const repoTech = repoTechSet(repo);
  return (technologies ?? []).filter((t) => {
    const key = t.toLowerCase();
    return knownTech.has(key) && repoTech.has(key);
  });
}

/* ------------------------------------------------------------------ */
/*  Hallucination-prevention validators                                */
/* ------------------------------------------------------------------ */

/**
 * True when every number in `text` traces back to the user's data. Lines
 * that fail are dropped: a resume is exported and sent to employers, so an
 * invented "40%" or "10,000 users" is worse than a shorter list.
 */
function isGrounded(
  text: string,
  facts: GroundingFacts,
  section: string
): boolean {
  const ungrounded = findUngroundedClaims(text, facts);
  if (ungrounded.length === 0) return true;
  console.warn(
    `Dropped AI ${section} with numbers not in the data: ${ungrounded.join(", ")}`
  );
  return false;
}

/**
 * True when `text` makes no unsupported qualitative claim (leadership,
 * deployment/production status, sole ownership, unevidenced architecture
 * or performance claims, overstated technology expertise). `repo` grounds
 * architecture/performance claims against that one repository's evidence;
 * omit it for repo-agnostic text (professional summary, skills summary).
 */
function isQualitativelyGrounded(
  text: string,
  facts: QualitativeFacts,
  section: string,
  repo?: RepositoryAnalysis | null
): boolean {
  const unsupported = findUnsupportedQualitativeClaims(text, facts, repo);
  if (unsupported.length === 0) return true;
  console.warn(
    `Dropped AI ${section} with unsupported claims: ${unsupported.join(", ")}`
  );
  return false;
}

/**
 * Validates bullet points against the actual classification data.
 * Strips any technologies that don't appear in the real tech stack, drops
 * bullets that state numbers the data doesn't support, and clamps
 * confidence to 0-100.
 */
function validateBulletPoints(
  bullets: unknown[],
  classification: ContributionClassification
): ResumeBulletPoint[] {
  const knownTech = buildKnownTechSet(classification);
  const knownRepos = buildKnownRepoSet(classification);
  const facts = buildGroundingFacts(classification);
  const qualitativeFacts = buildQualitativeFacts(classification);

  return bullets.flatMap((candidate) => {
    if (
      !isRecord(candidate) ||
      typeof candidate.text !== "string" ||
      candidate.text.trim().length === 0
    ) {
      return [];
    }

    const repository =
      typeof candidate.repository === "string" ? candidate.repository : "";
    const resolvedRepo = repository.trim()
      ? resolveRepo(classification, repository)
      : null;

    if (
      !isGrounded(candidate.text, facts, "bullet") ||
      !isQualitativelyGrounded(
        candidate.text,
        qualitativeFacts,
        "bullet",
        resolvedRepo
      )
    ) {
      return [];
    }

    const rawConfidence = candidate.confidence;
    const hasNumericConfidence =
      (typeof rawConfidence === "number" ||
        (typeof rawConfidence === "string" && rawConfidence.trim() !== "")) &&
      Number.isFinite(Number(rawConfidence));
    const confidence = hasNumericConfidence
      ? Math.max(0, Math.min(100, Number(rawConfidence)))
      : 50;

    return [
      {
        text: candidate.text.trim(),
        // An unknown repo shows as a general contribution rather than being
        // credited to the user's top repository.
        repository: knownRepos.has(repository.toLowerCase()) ? repository : "",
        confidence,
        // A named repository limits the tags to its own evidence. A bullet that
        // names none is a general contribution, so profile-wide tags apply.
        technologies: repository.trim()
          ? filterToRepo(
              stringArray(candidate.technologies),
              resolvedRepo,
              knownTech
            )
          : stringArray(candidate.technologies).filter((technology) =>
              knownTech.has(technology.toLowerCase())
            ),
      },
    ];
  });
}

/**
 * Validates project descriptions against actual classification data.
 * Ensures repository names match real repos and technologies are genuine,
 * lists each repository once and keeps at most MAX_PROJECT_DESCRIPTIONS.
 */
function validateProjectDescriptions(
  projects: unknown[],
  classification: ContributionClassification
): ProjectDescription[] {
  const knownTech = buildKnownTechSet(classification);
  const facts = buildGroundingFacts(classification);
  const qualitativeFacts = buildQualitativeFacts(classification);
  const listedRepos = new Set<string>();
  const reposByFullName = new Map(
    classification.repositoryAnalyses.map((repo) => [
      repo.nameWithOwner.toLowerCase(),
      repo,
    ])
  );
  const reposByShortName = new Map<string, RepositoryAnalysis | null>();
  for (const repo of reposByFullName.values()) {
    const shortName = repo.name.toLowerCase();
    // A null entry marks a name shared by distinct repositories.
    reposByShortName.set(
      shortName,
      reposByShortName.has(shortName) ? null : repo
    );
  }

  const validated = projects.flatMap((candidate) => {
    if (!isRecord(candidate)) {
      return [];
    }

    const name =
      typeof candidate.name === "string" ? candidate.name.toLowerCase() : "";
    const nameWithOwner =
      typeof candidate.nameWithOwner === "string"
        ? candidate.nameWithOwner.toLowerCase()
        : "";
    const lookupName = nameWithOwner.includes("/")
      ? nameWithOwner
      : name || nameWithOwner;
    const match = lookupName.includes("/")
      ? reposByFullName.get(lookupName)
      : reposByShortName.get(lookupName);

    // The model can describe one repo twice, e.g. by name and by owner/name.
    if (!match || listedRepos.has(match.nameWithOwner)) {
      return [];
    }
    listedRepos.add(match.nameWithOwner);

    const description =
      typeof candidate.description === "string"
        ? candidate.description.trim()
        : "";

    return [
      {
        name: match.name,
        nameWithOwner: match.nameWithOwner,
        url: match.url,
        description:
          description &&
          isGrounded(description, facts, "project description") &&
          isQualitativelyGrounded(
            description,
            qualitativeFacts,
            "project description",
            match
          )
            ? description
            : (match.description ?? ""),
        highlights: stringArray(candidate.highlights)
          .map((highlight) => highlight.trim())
          .filter(
            (highlight) =>
              highlight.length > 0 &&
              isGrounded(highlight, facts, "project highlight") &&
              isQualitativelyGrounded(
                highlight,
                qualitativeFacts,
                "project highlight",
                match
              )
          ),
        technologies: filterToRepo(
          stringArray(candidate.technologies),
          match,
          knownTech
        ),
      },
    ];
  });

  return validated.slice(0, MAX_PROJECT_DESCRIPTIONS);
}

/* ------------------------------------------------------------------ */
/*  Rule-based fallback generators                                     */
/* ------------------------------------------------------------------ */

/** Generates simple template-based bullet points when AI is unavailable. */
const resumeLabels = {
  es: {
    contributions: "Contribuciones",
    merged: "Pull requests integradas",
    lines: "Líneas añadidas",
    repos: "Repositorios",
    languages: "Lenguajes",
    skills: "Tecnologías",
    frameworks: "Frameworks y bibliotecas",
    tools: "Herramientas y plataformas",
    project: "Proyecto",
    role: "Perfil",
  },
  hi: {
    contributions: "योगदान",
    merged: "मर्ज किए गए pull requests",
    lines: "जोड़ी गई पंक्तियाँ",
    repos: "रिपॉज़िटरी",
    languages: "प्रोग्रामिंग भाषाएँ",
    skills: "तकनीकी कौशल",
    frameworks: "फ़्रेमवर्क और लाइब्रेरी",
    tools: "टूल और प्लेटफ़ॉर्म",
    project: "प्रोजेक्ट",
    role: "भूमिका",
  },
  "pt-BR": {
    contributions: "Contribuições",
    merged: "Pull requests integrados",
    lines: "Linhas adicionadas",
    repos: "Repositórios",
    languages: "Linguagens",
    skills: "Tecnologias",
    frameworks: "Frameworks e bibliotecas",
    tools: "Ferramentas e plataformas",
    project: "Projeto",
    role: "Perfil",
  },
} satisfies Record<Exclude<AppLocale, "en">, Record<string, string>>;

function fallbackBulletPoints(
  classification: ContributionClassification,
  role: TargetRole,
  locale: AppLocale
): ResumeBulletPoint[] {
  const repos = rankRepositoriesForRole(
    classification.repositoryAnalyses,
    role
  ).slice(0, 6);
  const { contributionScores } = classification;

  const bullets: ResumeBulletPoint[] = [];

  for (const repo of repos) {
    const langs = repo.languages.slice(0, 3).join(", ");
    const prs = repo.prsMerged;
    const adds = repo.totalAdditions;

    if (locale !== "en") {
      const labels = resumeLabels[locale];
      if (prs || adds || repo.contributionHighlights?.length) {
        const details = [
          prs && `${labels.merged}: ${prs}`,
          adds && `${labels.lines}: ${adds}`,
          langs,
        ].filter(Boolean);
        bullets.push({
          text: `${labels.contributions} · ${repo.name}. ${details.join(" · ")}`,
          repository: repo.name,
          confidence: prs ? 90 : adds ? 80 : 70,
          technologies: repo.languages.slice(0, 3),
        });
      }
      continue;
    }
    if (prs > 0) {
      bullets.push({
        text: `Contributed ${prs} merged pull request${prs > 1 ? "s" : ""} to ${repo.name}${adds > 0 ? `, adding ${adds.toLocaleString()} lines` : ""}${langs ? ` in ${langs}` : ""}.`,
        repository: repo.name,
        confidence: 90,
        technologies: repo.languages.slice(0, 3),
      });
    } else if (adds > 0) {
      bullets.push({
        text: `Developed features for ${repo.name}${langs ? ` using ${langs}` : ""}, contributing ${adds.toLocaleString()} lines of code.`,
        repository: repo.name,
        confidence: 80,
        technologies: repo.languages.slice(0, 3),
      });
    } else if (repo.contributionHighlights?.length) {
      // Commits carry no line counts, so commit-only repos never had adds > 0
      bullets.push({
        text: `Developed features for ${repo.name}${langs ? ` using ${langs}` : ""}.`,
        repository: repo.name,
        confidence: 70,
        technologies: repo.languages.slice(0, 3),
      });
    }
  }

  // Add an overall stats bullet if we have enough data
  if (locale === "en" && contributionScores.totalPRsMerged > 0) {
    const avgSize =
      contributionScores.avgPRSize > 0
        ? ` with an average size of ${contributionScores.avgPRSize.toLocaleString()} changed lines`
        : "";
    bullets.push({
      text: `Merged ${count(contributionScores.totalPRsMerged, "pull request")} across ${count(contributionScores.totalReposContributed, "repository", "repositories")}${avgSize}.`,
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
  role: TargetRole,
  locale: AppLocale
): ProjectDescription[] {
  return rankRepositoriesForRole(classification.repositoryAnalyses, role)
    .slice(0, 4)
    .map((repo) => {
      const langs = repo.languages.slice(0, 3).join(", ");
      if (locale !== "en") {
        const labels = resumeLabels[locale];
        return {
          name: repo.name,
          nameWithOwner: repo.nameWithOwner,
          url: repo.url,
          description: `${labels.project}: ${repo.name}`,
          highlights: [
            `${labels.merged}: ${repo.prsMerged}`,
            `${labels.lines}: ${repo.totalAdditions}`,
          ],
          technologies: repo.languages.slice(0, 5),
        };
      }
      return {
        name: repo.name,
        nameWithOwner: repo.nameWithOwner,
        url: repo.url,
        description:
          repo.description ??
          `A ${repo.complexity}-complexity project${langs ? ` using ${langs}` : ""}.`,
        highlights: [
          repo.prsMerged > 0
            ? `${count(repo.prsMerged, "pull request")} merged`
            : null,
          repo.totalAdditions > 0
            ? `${repo.totalAdditions.toLocaleString()} lines added`
            : null,
          repo.topics.length > 0
            ? `Topics: ${repo.topics.slice(0, 4).join(", ")}`
            : null,
        ].filter((h): h is string => h !== null),
        technologies: repo.languages.slice(0, 5),
      };
    });
}

/** Generates a simple professional summary from classification data. */
function fallbackProfessionalSummary(
  classification: ContributionClassification,
  role: TargetRole,
  locale: AppLocale
): string {
  const { contributionScores, primaryDomain } = classification;
  const { totalCommits, totalPRsMerged, totalReposContributed } =
    contributionScores;
  const topLangs = contributionScores.topLanguages.slice(0, 3).join(", ");
  if (locale !== "en") {
    const labels = resumeLabels[locale];
    return (
      [
        `${labels.role}: ${role}`,
        `${labels.repos}: ${totalReposContributed}`,
        `Commits: ${totalCommits}`,
        `${labels.merged}: ${totalPRsMerged}`,
        topLangs && `${labels.languages}: ${topLangs}`,
      ]
        .filter(Boolean)
        .join(". ") + "."
    );
  }
  const counts = [
    totalCommits > 0 && count(totalCommits, "commit"),
    totalPRsMerged > 0 && count(totalPRsMerged, "merged pull request"),
  ].filter(Boolean);
  return (
    `${role} with hands-on ${domainLabel(primaryDomain)} engineering experience.` +
    (counts.length && totalReposContributed > 0
      ? ` Contributed ${counts.join(" and ")} across ${count(totalReposContributed, "repository", "repositories")}.`
      : "") +
    (topLangs ? ` Proficient in ${topLangs}.` : "")
  );
}

/** Generates a simple skill summary and categories from classification data. */
function fallbackSkillSummary(
  classification: ContributionClassification,
  locale: AppLocale
): {
  summary: string;
  skills: SkillCategory[];
} {
  const { techStack } = classification;

  const skills: SkillCategory[] = [];

  if (techStack.languages.length > 0) {
    skills.push({
      category: locale === "en" ? "Languages" : resumeLabels[locale].languages,
      skills: techStack.languages.map((t) => t.name),
    });
  }
  if (techStack.frameworks.length > 0) {
    skills.push({
      category:
        locale === "en"
          ? "Frameworks & Libraries"
          : resumeLabels[locale].frameworks,
      skills: techStack.frameworks.map((t) => t.name),
    });
  }
  if (techStack.tools.length > 0) {
    skills.push({
      category:
        locale === "en" ? "Tools & Platforms" : resumeLabels[locale].tools,
      skills: techStack.tools.map((t) => t.name),
    });
  }

  const allNames = skills.flatMap((c) => c.skills);
  const summary =
    allNames.length > 0
      ? locale !== "en"
        ? `${resumeLabels[locale].skills}: ${allNames.join(", ")}.`
        : `Technical skills spanning ${count(allNames.length, "technology", "technologies")} including ${allNames.slice(0, 5).join(", ")}.`
      : "";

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
  role: TargetRole,
  prompt: string,
  locale: AppLocale,
  onAnswer?: () => void
): Promise<GeneratedSection<ResumeBulletPoint[]>> {
  const raw = await callGroqAPI(prompt, { locale, onAnswer });

  if (!raw) {
    return {
      data: fallbackBulletPoints(classification, role, locale),
      usedFallback: true,
    };
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
    console.warn("Failed to parse bullet points from AI — using fallback");
    return {
      data: fallbackBulletPoints(classification, role, locale),
      usedFallback: true,
    };
  }

  const validated = validateBulletPoints(parsed, classification);
  return validated.length > 0
    ? { data: validated, usedFallback: false }
    : {
        data: fallbackBulletPoints(classification, role, locale),
        usedFallback: true,
      };
}

/**
 * Generates rich project descriptions for the target role using the
 * Groq API.
 */
async function generateProjectDescriptions(
  classification: ContributionClassification,
  role: TargetRole,
  prompt: string,
  locale: AppLocale,
  onAnswer?: () => void
): Promise<GeneratedSection<ProjectDescription[]>> {
  // Every project must name one of the user's repositories, so with none the
  // model's answer would always be rejected. An empty section is the result.
  if (classification.repositoryAnalyses.length === 0) {
    return { data: [], usedFallback: false };
  }

  const raw = await callGroqAPI(prompt, { locale, onAnswer });

  if (!raw) {
    return {
      data: fallbackProjectDescriptions(classification, role, locale),
      usedFallback: true,
    };
  }

  const parsed = safeParseJSON<unknown>(raw);
  if (!parsed || !Array.isArray(parsed) || parsed.length === 0) {
    console.warn(
      "Failed to parse project descriptions from AI — using fallback"
    );
    return {
      data: fallbackProjectDescriptions(classification, role, locale),
      usedFallback: true,
    };
  }

  const validated = validateProjectDescriptions(parsed, classification);
  return validated.length > 0
    ? { data: validated, usedFallback: false }
    : {
        data: fallbackProjectDescriptions(classification, role, locale),
        usedFallback: true,
      };
}

/**
 * Generates a professional summary paragraph tailored to the target role
 * using the Groq API.
 */
async function generateProfessionalSummary(
  classification: ContributionClassification,
  role: TargetRole,
  prompt: string,
  locale: AppLocale,
  onAnswer?: () => void
): Promise<GeneratedSection<string>> {
  const raw = await callGroqAPI(prompt, { locale, plainText: true, onAnswer });

  if (!raw) {
    return {
      data: fallbackProfessionalSummary(classification, role, locale),
      usedFallback: true,
    };
  }

  // The professional summary is plain text — no JSON parsing needed.
  // Basic sanity check: must be at least 50 characters.
  const summary = cleanPlainText(raw);
  if (
    summary.length < 50 ||
    !isGrounded(summary, buildGroundingFacts(classification), "summary") ||
    !isQualitativelyGrounded(
      summary,
      buildQualitativeFacts(classification),
      "summary"
    )
  ) {
    return {
      data: fallbackProfessionalSummary(classification, role, locale),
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
  role: TargetRole,
  prompt: string,
  locale: AppLocale,
  onAnswer?: () => void
): Promise<GeneratedSection<{ summary: string; skills: SkillCategory[] }>> {
  // Only detected technologies survive validation, so with none the model's
  // answer would always be rejected. An empty section is the result.
  const knownTech = buildKnownTechSet(classification);
  if (knownTech.size === 0) {
    return { data: { summary: "", skills: [] }, usedFallback: false };
  }

  const raw = await callGroqAPI(prompt, { locale, onAnswer });

  if (!raw) {
    return {
      data: fallbackSkillSummary(classification, locale),
      usedFallback: true,
    };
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
    return {
      data: fallbackSkillSummary(classification, locale),
      usedFallback: true,
    };
  }

  // Keep only known technologies, each listed once across all categories
  const listedSkills = new Set<string>();
  const validatedSkills: SkillCategory[] = parsed.skills.flatMap(
    (candidate) => {
      if (!isRecord(candidate) || typeof candidate.category !== "string") {
        return [];
      }

      const category = candidate.category.trim();
      const skills = stringArray(candidate.skills).flatMap((rawSkill) => {
        const trimmed = rawSkill.trim();
        const key = trimmed.toLowerCase();
        if (!trimmed || !knownTech.has(key) || listedSkills.has(key)) {
          return [];
        }
        listedSkills.add(key);
        return [trimmed];
      });

      return category && skills.length > 0 ? [{ category, skills }] : [];
    }
  );

  if (validatedSkills.length === 0) {
    return {
      data: fallbackSkillSummary(classification, locale),
      usedFallback: true,
    };
  }

  const cleanedSummary = cleanPlainText(parsed.summary);
  const facts = buildGroundingFacts(classification);
  const qualitativeFacts = buildQualitativeFacts(classification);
  const summary =
    cleanedSummary.length > 0 &&
    isGrounded(cleanedSummary, facts, "skill summary") &&
    isQualitativelyGrounded(cleanedSummary, qualitativeFacts, "skill summary")
      ? cleanedSummary
      : fallbackSkillSummary(classification, locale).summary;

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
 * @param prompts        - Prompts already built for this classification and
 *                         role; built here when the caller has none.
 * @param options        - Set `useAi: false` to skip Groq and return fallback sections.
 *                         `onAnswer` runs once for each of the four Groq
 *                         calls that was made and answered.
 * @returns A complete `ResumeContent` ready for rendering or export.
 */
export async function generateResumeContent(
  classification: ContributionClassification,
  role: TargetRole,
  prompts: ResumePrompts = buildResumePrompts(classification, role),
  options: { locale?: AppLocale; useAi?: boolean; onAnswer?: () => void } = {}
): Promise<ResumeContent> {
  const locale = options.locale ?? defaultLocale;
  if (options.useAi === false) {
    const skillFallback = fallbackSkillSummary(classification, locale);
    return {
      role,
      professionalSummary: fallbackProfessionalSummary(
        classification,
        role,
        locale
      ),
      bulletPoints: fallbackBulletPoints(classification, role, locale),
      projectDescriptions: fallbackProjectDescriptions(
        classification,
        role,
        locale
      ),
      skillSummary: skillFallback.summary,
      skills: skillFallback.skills,
      generatedAt: new Date().toISOString(),
      source: "fallback",
    };
  }

  // Run all four generators in parallel for speed
  const { onAnswer } = options;
  const [bulletResult, projectResult, summaryResult, skillResult] =
    await Promise.all([
      generateBulletPoints(
        classification,
        role,
        prompts.bulletPoints,
        locale,
        onAnswer
      ),
      generateProjectDescriptions(
        classification,
        role,
        prompts.projectDescriptions,
        locale,
        onAnswer
      ),
      generateProfessionalSummary(
        classification,
        role,
        prompts.professionalSummary,
        locale,
        onAnswer
      ),
      generateSkillSummary(
        classification,
        role,
        prompts.skillSummary,
        locale,
        onAnswer
      ),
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
