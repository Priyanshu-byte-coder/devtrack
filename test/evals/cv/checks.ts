import {
  buildGroundingFacts,
  findUngroundedClaims,
} from "../../../src/lib/cv/cv-grounding";
import type {
  ContributionClassification,
  ResumeContent,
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

/**
 * Grades a generated `ResumeContent` against CV grounding, schema, and voice
 * rules. Returns one message per broken rule; an empty list means it passed.
 */
export function gradeResumeContent(
  content: ResumeContent,
  classification: ContributionClassification
): string[] {
  const failures: string[] = [];
  const facts = buildGroundingFacts(classification);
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
    for (const claim of findUngroundedClaims(text, facts)) {
      failures.push(`bullet[${idx}] ungrounded claim: ${claim}`);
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

    for (const claim of findUngroundedClaims(project.description, facts)) {
      failures.push(`project[${idx}] description ungrounded claim: ${claim}`);
    }
    for (const [hIdx, highlight] of project.highlights.entries()) {
      if (!highlight.trim()) {
        failures.push(`project[${idx}].highlights[${hIdx}] is blank`);
        continue;
      }
      for (const claim of findUngroundedClaims(highlight, facts)) {
        failures.push(
          `project[${idx}].highlights[${hIdx}] ungrounded claim: ${claim}`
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
