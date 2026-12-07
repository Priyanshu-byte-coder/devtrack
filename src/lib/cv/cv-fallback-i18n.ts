import "server-only";
import type { AppLocale } from "@/i18n/config";
import type {
  ContributionClassification,
  TargetRole,
  ResumeBulletPoint,
  ProjectDescription,
  SkillCategory,
} from "@/types/cv-types";
import { rankRepositoriesForRole } from "@/lib/cv/cv-repository-ranking";

/**
 * Non-English rule-based fallback content for the CV generator, used only
 * when the AI call is unavailable or fails and the requested locale isn't
 * English. Kept separate from cv-ai-generator.ts's English templates so
 * that output (and its tests) stay byte-for-byte unchanged for "en".
 *
 * These are short, simple, label-style sentences built from terminology
 * already reviewed and shipped in messages/{es,hi,pt-BR}.json (e.g. "PRs
 * fusionadas", "मर्ज किए गए PR", "PRs mesclados") rather than freeform
 * prose, to keep translation-quality risk low. Still worth a native-speaker
 * proofread before this ships to users.
 */

export type SupportedFallbackLocale = Exclude<AppLocale, "en">;

export function isSupportedFallbackLocale(
  locale: AppLocale
): locale is SupportedFallbackLocale {
  return locale === "es" || locale === "hi" || locale === "pt-BR";
}

interface LocaleVocab {
  /** "{n} <prLabel>" — always this plural form, matching the shipped prsMergedBadge string. */
  prLabel: string;
  lineLabel: string;
  repoLabel: string;
  topicsLabel: string;
  technologiesLabel: string;
  various: string;
  and: string;
  /** "." for es/pt-BR, "।" (danda) for hi — matches existing Groq sentence-boundary handling. */
  sentenceEnd: string;
  commitLabel: (n: number) => string;
  domain: Record<string, string>;
  complexity: Record<"low" | "medium" | "high", string>;
  skillCategories: { languages: string; frameworks: string; tools: string };
}

const VOCAB: Record<SupportedFallbackLocale, LocaleVocab> = {
  es: {
    prLabel: "PRs fusionadas",
    lineLabel: "líneas añadidas",
    repoLabel: "repositorios",
    topicsLabel: "Temas",
    technologiesLabel: "tecnologías",
    various: "Varios",
    and: "y",
    sentenceEnd: ".",
    commitLabel: (n) => `${n} commit${n === 1 ? "" : "s"}`,
    domain: {
      Frontend: "Frontend",
      Backend: "Backend",
      AI_ML: "IA / ML",
      DevOps: "DevOps",
      DataScience: "Ciencia de datos",
      Security: "Seguridad",
      Mobile: "Móvil",
      Systems: "Sistemas",
      FullStack: "Full-stack",
    },
    complexity: { low: "baja", medium: "media", high: "alta" },
    skillCategories: {
      languages: "Lenguajes",
      frameworks: "Frameworks y librerías",
      tools: "Herramientas y plataformas",
    },
  },
  hi: {
    prLabel: "PR मर्ज किए गए",
    lineLabel: "पंक्तियाँ जोड़ी गईं",
    repoLabel: "रिपॉजिटरी",
    topicsLabel: "विषय",
    technologiesLabel: "तकनीकों",
    various: "विविध",
    and: "और",
    sentenceEnd: "।",
    commitLabel: (n) => `${n} कमिट`,
    domain: {
      Frontend: "फ़्रंटएंड",
      Backend: "बैकएंड",
      AI_ML: "AI / ML",
      DevOps: "DevOps",
      DataScience: "डेटा साइंस",
      Security: "सुरक्षा",
      Mobile: "मोबाइल",
      Systems: "सिस्टम्स",
      FullStack: "फुल-स्टैक",
    },
    complexity: { low: "निम्न", medium: "मध्यम", high: "उच्च" },
    skillCategories: {
      languages: "भाषाएं",
      frameworks: "फ्रेमवर्क और लाइब्रेरी",
      tools: "उपकरण और प्लेटफॉर्म",
    },
  },
  "pt-BR": {
    prLabel: "PRs mesclados",
    lineLabel: "linhas adicionadas",
    repoLabel: "repositórios",
    topicsLabel: "Tópicos",
    technologiesLabel: "tecnologias",
    various: "Vários",
    and: "e",
    sentenceEnd: ".",
    commitLabel: (n) => `${n} commit${n === 1 ? "" : "s"}`,
    domain: {
      Frontend: "Frontend",
      Backend: "Backend",
      AI_ML: "IA / ML",
      DevOps: "DevOps",
      DataScience: "Ciência de dados",
      Security: "Segurança",
      Mobile: "Mobile",
      Systems: "Sistemas",
      FullStack: "Full-stack",
    },
    complexity: { low: "baixa", medium: "média", high: "alta" },
    skillCategories: {
      languages: "Linguagens",
      frameworks: "Frameworks e bibliotecas",
      tools: "Ferramentas e plataformas",
    },
  },
};

export function localizedDomainLabel(
  domain: string,
  locale: SupportedFallbackLocale
): string {
  return VOCAB[locale].domain[domain] ?? domain;
}

/** Generates simple localized template-based bullet points when AI is unavailable. */
export function localizedFallbackBulletPoints(
  classification: ContributionClassification,
  role: TargetRole,
  locale: SupportedFallbackLocale
): ResumeBulletPoint[] {
  const v = VOCAB[locale];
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

    if (prs > 0) {
      bullets.push({
        text: `${repo.name}: ${prs} ${v.prLabel}${adds > 0 ? `, ${adds.toLocaleString()} ${v.lineLabel}` : ""}${langs ? ` (${langs})` : ""}${v.sentenceEnd}`,
        repository: repo.name,
        confidence: 90,
        technologies: repo.languages.slice(0, 3),
      });
    } else if (adds > 0) {
      bullets.push({
        text: `${repo.name}: ${adds.toLocaleString()} ${v.lineLabel}${langs ? ` (${langs})` : ""}${v.sentenceEnd}`,
        repository: repo.name,
        confidence: 80,
        technologies: repo.languages.slice(0, 3),
      });
    } else if (repo.contributionHighlights?.length) {
      bullets.push({
        text: `${repo.name}${langs ? ` (${langs})` : ""}${v.sentenceEnd}`,
        repository: repo.name,
        confidence: 70,
        technologies: repo.languages.slice(0, 3),
      });
    }
  }

  if (contributionScores.totalPRsMerged > 0) {
    const avgSize =
      contributionScores.avgPRSize > 0
        ? `, ${contributionScores.avgPRSize.toLocaleString()} ${v.lineLabel}`
        : "";
    bullets.push({
      text: `${contributionScores.totalPRsMerged} ${v.prLabel} — ${contributionScores.totalReposContributed} ${v.repoLabel}${avgSize}${v.sentenceEnd}`,
      repository: repos[0]?.name ?? v.various,
      confidence: 95,
      technologies: contributionScores.topLanguages.slice(0, 3),
    });
  }

  return bullets;
}

/** Generates simple localized template-based project descriptions. */
export function localizedFallbackProjectDescriptions(
  classification: ContributionClassification,
  role: TargetRole,
  locale: SupportedFallbackLocale
): ProjectDescription[] {
  const v = VOCAB[locale];
  return rankRepositoriesForRole(classification.repositoryAnalyses, role)
    .slice(0, 4)
    .map((repo) => {
      const langs = repo.languages.slice(0, 3).join(", ");
      return {
        name: repo.name,
        nameWithOwner: repo.nameWithOwner,
        url: repo.url,
        description:
          repo.description ??
          `${v.complexity[repo.complexity]}${langs ? ` — ${langs}` : ""}${v.sentenceEnd}`,
        highlights: [
          repo.prsMerged > 0 ? `${repo.prsMerged} ${v.prLabel}` : null,
          repo.totalAdditions > 0
            ? `${repo.totalAdditions.toLocaleString()} ${v.lineLabel}`
            : null,
          repo.topics.length > 0
            ? `${v.topicsLabel}: ${repo.topics.slice(0, 4).join(", ")}`
            : null,
        ].filter((h): h is string => h !== null),
        technologies: repo.languages.slice(0, 5),
      };
    });
}

/** Generates a simple localized professional summary from classification data. */
export function localizedFallbackProfessionalSummary(
  classification: ContributionClassification,
  role: TargetRole,
  locale: SupportedFallbackLocale
): string {
  const v = VOCAB[locale];
  const { contributionScores, primaryDomain } = classification;
  const { totalCommits, totalPRsMerged, totalReposContributed } =
    contributionScores;
  const topLangs = contributionScores.topLanguages.slice(0, 3).join(", ");
  const counts = [
    totalCommits > 0 ? v.commitLabel(totalCommits) : null,
    totalPRsMerged > 0 ? `${totalPRsMerged} ${v.prLabel}` : null,
  ].filter((c): c is string => c !== null);

  let text = `${role} — ${localizedDomainLabel(primaryDomain, locale)}${v.sentenceEnd}`;
  if (counts.length && totalReposContributed > 0) {
    text += ` ${counts.join(` ${v.and} `)} — ${totalReposContributed} ${v.repoLabel}${v.sentenceEnd}`;
  }
  if (topLangs) {
    text += ` ${topLangs}${v.sentenceEnd}`;
  }
  return text;
}

/** Generates a simple localized skill summary and categories from classification data. */
export function localizedFallbackSkillSummary(
  classification: ContributionClassification,
  locale: SupportedFallbackLocale
): { summary: string; skills: SkillCategory[] } {
  const v = VOCAB[locale];
  const { techStack } = classification;

  const skills: SkillCategory[] = [];
  if (techStack.languages.length > 0) {
    skills.push({
      category: v.skillCategories.languages,
      skills: techStack.languages.map((t) => t.name),
    });
  }
  if (techStack.frameworks.length > 0) {
    skills.push({
      category: v.skillCategories.frameworks,
      skills: techStack.frameworks.map((t) => t.name),
    });
  }
  if (techStack.tools.length > 0) {
    skills.push({
      category: v.skillCategories.tools,
      skills: techStack.tools.map((t) => t.name),
    });
  }

  const allNames = skills.flatMap((c) => c.skills);
  const summary = `${allNames.length} ${v.technologiesLabel}: ${allNames.slice(0, 5).join(", ")}${v.sentenceEnd}`;

  return { summary, skills };
}
