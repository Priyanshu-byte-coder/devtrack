import {
  cleanPlainText,
  safeParseJSON,
} from "../../../src/lib/cv/cv-ai-generator";
import {
  buildBulletGroundingFacts,
  buildGroundingFacts,
  buildProjectGroundingFacts,
  findUngroundedClaims,
  reposNamedInText,
} from "../../../src/lib/cv/cv-grounding";
import {
  buildQualitativeFacts,
  findUnsupportedQualitativeClaims,
} from "../../../src/lib/cv/cv-qualitative-grounding";
import type {
  ContributionClassification,
  RepositoryAnalysis,
  ResumeContent,
  TargetRole,
} from "../../../src/types/cv-types";

const MARKDOWN_OR_PREAMBLE = /^```|\*\*|^\s*([-*•#]|\d+\.)\s/m;
const PREAMBLE_RE = /^(?:sure[,!.]?\s*)?here(?:'s| is)\b/i;
const PERSON_PRONOUN_RE =
  /(?:\bI(?:'[a-z]+)?\b|\b(?:he|she|they|his|her|their)\b)/;

function knownTechSet(classification: ContributionClassification): Set<string> {
  return new Set([
    ...classification.techStack.languages.map((t) => t.name.toLowerCase()),
    ...classification.techStack.frameworks.map((t) => t.name.toLowerCase()),
    ...classification.techStack.tools.map((t) => t.name.toLowerCase()),
  ]);
}

function knownRepoSet(classification: ContributionClassification): Set<string> {
  const repos = new Set<string>();
  for (const repo of classification.repositoryAnalyses) {
    repos.add(repo.name.toLowerCase());
    repos.add(repo.nameWithOwner.toLowerCase());
  }
  return repos;
}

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

/**
 * Grades a generated `ResumeContent` against CV grounding (numeric and
 * qualitative), schema, and voice rules. Returns one message per broken rule;
 * an empty list means it passed.
 */
export function gradeResumeContent(
  content: ResumeContent,
  classification: ContributionClassification
): string[] {
  const failures: string[] = [];
  const facts = buildGroundingFacts(classification);
  const qualitativeFacts = buildQualitativeFacts(classification);
  const knownTech = knownTechSet(classification);
  const knownRepos = knownRepoSet(classification);

  if (!content.professionalSummary.trim()) {
    failures.push("empty professionalSummary");
  } else {
    if (MARKDOWN_OR_PREAMBLE.test(content.professionalSummary)) {
      failures.push("professionalSummary contains markdown or list syntax");
    }
    if (PREAMBLE_RE.test(content.professionalSummary.trim())) {
      failures.push("professionalSummary starts with a preamble");
    }
    if (PERSON_PRONOUN_RE.test(content.professionalSummary)) {
      failures.push("professionalSummary breaks implied first-person voice");
    }
    for (const claim of findUngroundedClaims(
      content.professionalSummary,
      facts
    )) {
      failures.push(`professionalSummary ungrounded claim: ${claim}`);
    }
    for (const claim of findUnsupportedQualitativeClaims(
      content.professionalSummary,
      qualitativeFacts
    )) {
      failures.push(
        `professionalSummary unsupported qualitative claim: ${claim}`
      );
    }
  }

  for (const [idx, bullet] of content.bulletPoints.entries()) {
    const text = bullet.text.trim();
    if (!text) {
      failures.push(`bullet[${idx}] is empty`);
      continue;
    }
    if (MARKDOWN_OR_PREAMBLE.test(text)) {
      failures.push(`bullet[${idx}] contains markdown or list syntax`);
    }
    if (
      bullet.repository &&
      !knownRepos.has(bullet.repository.trim().toLowerCase())
    ) {
      failures.push(`bullet[${idx}] unknown repository: ${bullet.repository}`);
    }
    for (const tech of bullet.technologies) {
      if (!knownTech.has(tech.toLowerCase())) {
        failures.push(`bullet[${idx}] unsupported technology: ${tech}`);
      }
    }
    const resolvedRepo = bullet.repository
      ? resolveRepo(classification, bullet.repository)
      : null;
    const groundingRepos = [
      ...new Set(
        [resolvedRepo, ...reposNamedInText(classification, text)].filter(
          (repo): repo is RepositoryAnalysis => repo !== null
        )
      ),
    ];
    const reposToCheck: Array<RepositoryAnalysis | null> =
      groundingRepos.length > 0 ? groundingRepos : [null];
    for (const repo of reposToCheck) {
      const bulletFacts = buildBulletGroundingFacts(
        text,
        repo,
        facts,
        classification.repositoryAnalyses.length
      );
      for (const claim of findUngroundedClaims(text, bulletFacts)) {
        failures.push(`bullet[${idx}] ungrounded claim: ${claim}`);
      }
      for (const claim of findUnsupportedQualitativeClaims(
        text,
        qualitativeFacts,
        repo
      )) {
        failures.push(`bullet[${idx}] unsupported qualitative claim: ${claim}`);
      }
    }
  }

  const seenProjects = new Set<string>();
  for (const [idx, project] of content.projectDescriptions.entries()) {
    const fullName = project.nameWithOwner.toLowerCase();
    if (!knownRepos.has(fullName)) {
      failures.push(
        `project[${idx}] unknown repository: ${project.nameWithOwner}`
      );
    }
    if (seenProjects.has(fullName)) {
      failures.push(
        `project[${idx}] duplicate repository: ${project.nameWithOwner}`
      );
    }
    seenProjects.add(fullName);

    const matchedRepo = resolveRepo(classification, project.nameWithOwner);
    const projectFacts = matchedRepo
      ? buildProjectGroundingFacts(matchedRepo, facts)
      : facts;
    for (const claim of findUngroundedClaims(
      project.description,
      projectFacts
    )) {
      failures.push(`project[${idx}] description ungrounded claim: ${claim}`);
    }
    for (const claim of findUnsupportedQualitativeClaims(
      project.description,
      qualitativeFacts,
      matchedRepo
    )) {
      failures.push(
        `project[${idx}] description unsupported qualitative claim: ${claim}`
      );
    }
    for (const [hIdx, highlight] of project.highlights.entries()) {
      if (!highlight.trim()) {
        failures.push(`project[${idx}].highlights[${hIdx}] is blank`);
        continue;
      }
      for (const claim of findUngroundedClaims(highlight, projectFacts)) {
        failures.push(
          `project[${idx}].highlights[${hIdx}] ungrounded claim: ${claim}`
        );
      }
      for (const claim of findUnsupportedQualitativeClaims(
        highlight,
        qualitativeFacts,
        matchedRepo
      )) {
        failures.push(
          `project[${idx}].highlights[${hIdx}] unsupported qualitative claim: ${claim}`
        );
      }
    }
    for (const tech of project.technologies) {
      if (!knownTech.has(tech.toLowerCase())) {
        failures.push(`project[${idx}] unsupported technology: ${tech}`);
      }
    }
  }

  if (!content.skillSummary.trim()) {
    failures.push("empty skillSummary");
  } else {
    if (MARKDOWN_OR_PREAMBLE.test(content.skillSummary)) {
      failures.push("skillSummary contains markdown or list syntax");
    }
    for (const claim of findUngroundedClaims(content.skillSummary, facts)) {
      failures.push(`skillSummary ungrounded claim: ${claim}`);
    }
    for (const claim of findUnsupportedQualitativeClaims(
      content.skillSummary,
      qualitativeFacts
    )) {
      failures.push(`skillSummary unsupported qualitative claim: ${claim}`);
    }
  }

  const seenSkills = new Set<string>();
  for (const group of content.skills) {
    for (const skill of group.skills) {
      const key = skill.toLowerCase();
      if (!knownTech.has(key)) {
        failures.push(`skills unsupported technology: ${skill}`);
      }
      if (seenSkills.has(key)) {
        failures.push(`skills duplicate technology: ${skill}`);
      }
      seenSkills.add(key);
    }
  }

  return failures;
}

/** The model's reply text for each resume section, as it arrived. */
export interface RawResumeReplies {
  bulletPoints: string;
  projectDescriptions: string;
  professionalSummary: string;
  skillSummary: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function texts(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

/**
 * Grades the model's own replies, parsed the way `generateResumeContent`
 * parses them but before its validators drop or replace anything.
 *
 * `gradeResumeContent` on the final resume cannot catch a model that invents
 * numbers or repositories: the validators remove those lines, or swap the
 * whole section for a template, so the resume still passes. This grades what
 * the model wrote. Returns one message per broken rule.
 */
export function gradeRawResumeReplies(
  replies: RawResumeReplies,
  classification: ContributionClassification,
  role: TargetRole
): string[] {
  const failures: string[] = [];

  const bullets = safeParseJSON<unknown>(replies.bulletPoints);
  if (!Array.isArray(bullets) || bullets.length === 0) {
    failures.push("bulletPoints reply is not a non-empty JSON array");
  }
  const projects = safeParseJSON<unknown>(replies.projectDescriptions);
  if (!Array.isArray(projects) || projects.length === 0) {
    failures.push("projectDescriptions reply is not a non-empty JSON array");
  }
  const skills = safeParseJSON<unknown>(replies.skillSummary);
  if (!isRecord(skills) || !Array.isArray(skills.skills)) {
    failures.push("skillSummary reply is not an object with a skills array");
  }
  // The pipeline rejects a summary under 50 characters. An empty one is
  // reported by gradeResumeContent below.
  const summary = cleanPlainText(replies.professionalSummary);
  if (summary.length > 0 && summary.length < 50) {
    failures.push("professionalSummary is shorter than 50 characters");
  }

  const content: ResumeContent = {
    role,
    professionalSummary: summary,
    bulletPoints: (Array.isArray(bullets) ? bullets : []).map((bullet) => {
      const b = isRecord(bullet) ? bullet : {};
      return {
        text: text(b.text),
        repository: text(b.repository),
        confidence: 0,
        technologies: texts(b.technologies),
      };
    }),
    projectDescriptions: (Array.isArray(projects) ? projects : []).map(
      (project) => {
        const p = isRecord(project) ? project : {};
        return {
          name: text(p.name),
          nameWithOwner: text(p.nameWithOwner) || text(p.name),
          url: "",
          description: text(p.description),
          highlights: texts(p.highlights),
          technologies: texts(p.technologies),
        };
      }
    ),
    skillSummary: isRecord(skills) ? cleanPlainText(text(skills.summary)) : "",
    skills:
      isRecord(skills) && Array.isArray(skills.skills)
        ? skills.skills.map((group) => {
            const g = isRecord(group) ? group : {};
            return { category: text(g.category), skills: texts(g.skills) };
          })
        : [],
    generatedAt: "",
  };

  return [...failures, ...gradeResumeContent(content, classification)];
}
