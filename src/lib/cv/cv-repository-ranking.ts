import {
  CV_PREDEFINED_ROLES,
  DOMAIN_TECH_MAP,
  technologyForLanguage,
} from "@/lib/cv/cv-classifier";
import { escapeRegExp } from "@/lib/escape-regexp";
import type { RepositoryAnalysis, TargetRole } from "@/types/cv-types";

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
  ["vuejs", "vue"],
  ["vue js", "vue"],
  ["angularjs", "angular"],
  ["angular js", "angular"],
  ["tailwindcss", "tailwind"],
  ["tailwind css", "tailwind"],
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
const dataEngineeringEvidence = [
  "dbt",
  "etl",
  "data engineering",
  "data pipeline",
];

function roleEvidence(title: string): readonly string[] {
  if (/(?:^| )(?:frontend|front end)(?= |$)/.test(title)) {
    return frontendEvidence;
  }
  if (/(?:^| )data (?:engineer|engineering)(?= |$)/.test(title)) {
    return dataEngineeringEvidence;
  }
  return [];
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
  const secondaryEvidence = roleEvidence(title);

  return repositories
    .map((repository) => {
      const evidence = new Set([
        ...repository.languages.map((language) =>
          canonicalTechnology(technologyForLanguage(language))
        ),
        ...repository.topics.map(canonicalTopic),
      ]);
      const explicitMatches = [...requested].filter((technology) =>
        evidence.has(technology)
      ).length;
      const secondaryMatch = secondaryEvidence.some((label) =>
        evidence.has(label)
      );
      return { repository, explicitMatches, secondaryMatch };
    })
    .sort(
      (a, b) =>
        b.explicitMatches - a.explicitMatches ||
        Number(b.secondaryMatch) - Number(a.secondaryMatch)
    )
    .map(({ repository }) => repository);
}
