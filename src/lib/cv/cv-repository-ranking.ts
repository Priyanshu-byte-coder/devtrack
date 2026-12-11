import { CV_PREDEFINED_ROLES, DOMAIN_TECH_MAP } from "@/lib/cv/cv-classifier";
import { escapeRegExp } from "@/lib/escape-regexp";
import type {
  EngineeringDomain,
  RepositoryAnalysis,
  TargetRole,
} from "@/types/cv-types";

function normalize(value: string): string {
  return (
    value
      .toLowerCase()
      .match(/[\p{L}\p{N}+#]+/gu)
      ?.join(" ") ?? ""
  );
}

const presetsByTitle = new Map(
  CV_PREDEFINED_ROLES.map((role) => [normalize(role), role])
);

// Common GitHub topic and title spellings share a single ranking signal.
const technologyAliases = new Map([
  ["k8s", "kubernetes"],
  ["reactjs", "react"],
  ["react js", "react"],
  ["nodejs", "node js"],
  ["nextjs", "next js"],
  ["vuejs", "vue js"],
  ["vue js", "vue"],
  ["tailwindcss", "tailwind"],
  ["tailwind css", "tailwind"],
  ["golang", "go"],
  ["huggingface", "hugging face"],
  ["sklearn", "scikit learn"],
]);

function canonicalTechnology(label: string): string {
  const normalized = normalize(label);
  return technologyAliases.get(normalized) ?? normalized;
}

const knownTechnologies = new Set([
  ...Object.values(DOMAIN_TECH_MAP).flat().map(normalize),
  "javascript", // A GitHub language with no entry in the CV domain map.
]);

// Match longer phrases first so React Native does not count as React.
const technologyAlternatives = [
  ...knownTechnologies,
  ...technologyAliases.keys(),
]
  .sort((a, b) => b.length - a.length)
  .map(escapeRegExp)
  .join("|");
const technologyPattern = new RegExp(
  `(?:^| )(${technologyAlternatives})(?= |$)`,
  "g"
);

function canonicalTopic(topic: string): string {
  // Strip a supported project suffix only when the full stem is a technology.
  const compound = /^(.+)-(?:api|cluster|dashboard|operator)$/i.exec(topic);
  if (compound) {
    const technology = canonicalTechnology(compound[1]);
    if (knownTechnologies.has(technology)) return technology;
  }
  return canonicalTechnology(topic);
}

// TypeScript alone is also common in non-frontend repositories.
const frontendEvidence = DOMAIN_TECH_MAP.Frontend.map(normalize).filter(
  (technology) => technology !== "typescript"
);
const backendEvidence = DOMAIN_TECH_MAP.Backend.map(normalize);
const dataEngineeringEvidence = [
  "dbt",
  "etl",
  "data engineering",
  "data pipeline",
];

interface DomainRoleRule {
  pattern: RegExp;
  domain: EngineeringDomain;
  evidence: readonly string[];
}

const DOMAIN_ROLE_RULES: readonly DomainRoleRule[] = [
  {
    pattern: /(?:^| )(?:frontend|front end|ui)(?= |$)/,
    domain: "Frontend",
    evidence: frontendEvidence,
  },
  {
    pattern: /(?:^| )data (?:engineer|engineering)(?= |$)/,
    domain: "DataScience",
    evidence: dataEngineeringEvidence,
  },
  {
    pattern: /(?:^| )data (?:analyst|analytics|scientist|science)(?= |$)/,
    domain: "DataScience",
    evidence: DOMAIN_TECH_MAP.DataScience.map(normalize),
  },
  {
    pattern:
      /(?:^| )(?:ai|ml|machine learning|deep learning|llm|genai|gen ai|nlp)(?= |$)/,
    domain: "AI_ML",
    evidence: DOMAIN_TECH_MAP.AI_ML.map(normalize),
  },
  {
    pattern: /(?:^| )(?:backend|back end|api)(?= |$)/,
    domain: "Backend",
    evidence: backendEvidence,
  },
  {
    pattern: /(?:^| )(?:devops|sre|site reliability|ci cd)(?= |$)/,
    domain: "DevOps",
    evidence: DOMAIN_TECH_MAP.DevOps.map(normalize),
  },
  {
    pattern: /(?:^| )(?:security|appsec|infosec)(?= |$)/,
    domain: "Security",
    evidence: DOMAIN_TECH_MAP.Security.map(normalize),
  },
  {
    pattern: /(?:^| )(?:mobile|ios|android)(?= |$)/,
    domain: "Mobile",
    evidence: DOMAIN_TECH_MAP.Mobile.map(normalize),
  },
  {
    pattern: /(?:^| )(?:systems|embedded|firmware)(?= |$)/,
    domain: "Systems",
    evidence: DOMAIN_TECH_MAP.Systems.map(normalize),
  },
  {
    pattern: /(?:^| )full stack(?= |$)/,
    domain: "FullStack",
    evidence: [...frontendEvidence, ...backendEvidence],
  },
];

function roleSignals(title: string): {
  secondaryEvidence: readonly string[];
  domains: ReadonlySet<EngineeringDomain>;
} {
  const secondaryEvidence: string[] = [];
  const domains = new Set<EngineeringDomain>();

  for (const rule of DOMAIN_ROLE_RULES) {
    if (rule.pattern.test(title)) {
      secondaryEvidence.push(...rule.evidence);
      domains.add(rule.domain);
    }
  }

  return {
    secondaryEvidence: [...new Set(secondaryEvidence)],
    domains,
  };
}

export function rankRepositoriesForRole(
  repositories: readonly RepositoryAnalysis[],
  role: TargetRole
): RepositoryAnalysis[] {
  const title = normalize(role);
  const preset = presetsByTitle.get(title);
  if (preset) {
    return [...repositories].sort(
      (a, b) =>
        (b.relevanceByRole[preset] ?? 0) - (a.relevanceByRole[preset] ?? 0)
    );
  }

  const requested = new Set(
    Array.from(title.matchAll(technologyPattern), ([, match]) =>
      canonicalTechnology(match)
    )
  );
  const { secondaryEvidence, domains } = roleSignals(title);

  return repositories
    .map((repository) => {
      const evidence = new Set([
        ...repository.languages.map(canonicalTechnology),
        ...repository.topics.map(canonicalTopic),
      ]);
      const explicitMatches = [...requested].filter((technology) =>
        evidence.has(technology)
      ).length;
      const secondaryMatch = secondaryEvidence.some((label) =>
        evidence.has(label)
      );
      const domainMatch = repository.detectedDomains.some((domain) =>
        domains.has(domain)
      );
      return { repository, explicitMatches, secondaryMatch, domainMatch };
    })
    .sort(
      (a, b) =>
        b.explicitMatches - a.explicitMatches ||
        Number(b.secondaryMatch) - Number(a.secondaryMatch) ||
        Number(b.domainMatch) - Number(a.domainMatch)
    )
    .map(({ repository }) => repository);
}
