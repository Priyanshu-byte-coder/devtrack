import {
  buildGroundingFacts,
  findUngroundedClaims,
  type GroundingFacts,
} from "../../../src/lib/cv/cv-grounding";
import type {
  ContributionClassification,
  ResumeContent,
} from "../../../src/types/cv-types";

const MAX_PROJECTS = 4;

function knownTechSet(classification: ContributionClassification): Set<string> {
  return new Set(
    [
      ...classification.techStack.languages,
      ...classification.techStack.frameworks,
      ...classification.techStack.tools,
    ].map((t) => t.name.toLowerCase())
  );
}

function knownRepoSet(classification: ContributionClassification): Set<string> {
  const repos = new Set<string>();
  for (const repo of classification.repositoryAnalyses) {
    repos.add(repo.name.toLowerCase());
    repos.add(repo.nameWithOwner.toLowerCase());
  }
  return repos;
}

function checkGrounding(
  label: string,
  text: string,
  facts: GroundingFacts,
  failures: string[]
) {
  const ungrounded = findUngroundedClaims(text, facts);
  if (ungrounded.length > 0) {
    failures.push(`${label} has ungrounded claims: ${ungrounded.join(", ")}`);
  }
}

/**
 * Grades a generated `ResumeContent` object against the CV grounding and
 * prompt contracts. Returns one message per broken rule; empty means pass.
 */
export function gradeResumeContent(
  content: ResumeContent,
  classification: ContributionClassification
): string[] {
  const failures: string[] = [];
  const facts = buildGroundingFacts(classification);
  const tech = knownTechSet(classification);
  const repos = knownRepoSet(classification);
  const fullRepos = new Set(
    classification.repositoryAnalyses.map((r) => r.nameWithOwner.toLowerCase())
  );

  const summary = content.professionalSummary.trim();
  if (summary.length < 50) {
    failures.push(`professionalSummary too short (${summary.length} chars)`);
  }
  if (/^```/m.test(summary)) {
    failures.push("professionalSummary contains markdown code fences");
  }
  if (/^(?:sure[,!.]?\s*)?here(?:'s| is)\b/i.test(summary)) {
    failures.push("professionalSummary starts with conversational preamble");
  }
  if (/\b(?:I|I'm|I've|I'd|I'll)\b|\b(?:he|she|they)\b/i.test(summary)) {
    failures.push("professionalSummary uses first or third person pronouns");
  }
  checkGrounding("professionalSummary", summary, facts, failures);

  if (content.bulletPoints.length === 0) {
    failures.push("bulletPoints is empty");
  }
  content.bulletPoints.forEach((bullet, index) => {
    const text = bullet.text.trim();
    if (!text) {
      failures.push(`bullet[${index}] is empty`);
      return;
    }
    checkGrounding(`bullet[${index}]`, text, facts, failures);
    if (bullet.repository && !repos.has(bullet.repository.toLowerCase())) {
      failures.push(
        `bullet[${index}] references unknown repository: ${bullet.repository}`
      );
    }
    for (const t of bullet.technologies) {
      if (!tech.has(t.toLowerCase())) {
        failures.push(`bullet[${index}] references unknown technology: ${t}`);
      }
    }
  });

  if (
    classification.repositoryAnalyses.length > 0 &&
    content.projectDescriptions.length === 0
  ) {
    failures.push("projectDescriptions is empty");
  }
  if (content.projectDescriptions.length > MAX_PROJECTS) {
    failures.push(
      `expected at most ${MAX_PROJECTS} projects, got ${content.projectDescriptions.length}`
    );
  }
  const seenProjects = new Set<string>();
  content.projectDescriptions.forEach((project, index) => {
    const key = project.nameWithOwner.toLowerCase();
    if (!fullRepos.has(key)) {
      failures.push(
        `project[${index}] references unknown repository: ${project.nameWithOwner}`
      );
    } else if (seenProjects.has(key)) {
      failures.push(`duplicate project repository: ${project.nameWithOwner}`);
    }
    seenProjects.add(key);

    if (project.description.trim()) {
      checkGrounding(
        `project[${index}].description`,
        project.description,
        facts,
        failures
      );
    }
    project.highlights.forEach((highlight, hIndex) => {
      checkGrounding(
        `project[${index}].highlights[${hIndex}]`,
        highlight,
        facts,
        failures
      );
    });
    for (const t of project.technologies) {
      if (!tech.has(t.toLowerCase())) {
        failures.push(`project[${index}] references unknown technology: ${t}`);
      }
    }
  });

  const skillSummary = content.skillSummary.trim();
  if (!skillSummary) {
    failures.push("skillSummary is empty");
  } else {
    if (/^```/m.test(skillSummary)) {
      failures.push("skillSummary contains markdown code fences");
    }
    checkGrounding("skillSummary", skillSummary, facts, failures);
  }

  if (tech.size > 0 && content.skills.length === 0) {
    failures.push("skills categories are empty");
  }
  const seenSkills = new Set<string>();
  content.skills.forEach((category, index) => {
    if (!category.category.trim() || category.skills.length === 0) {
      failures.push(`skills[${index}] is missing category or items`);
    }
    for (const item of category.skills) {
      const normalized = item.toLowerCase();
      if (!tech.has(normalized)) {
        failures.push(
          `skills[${index}] references unknown technology: ${item}`
        );
      } else if (seenSkills.has(normalized)) {
        failures.push(`duplicate skill across categories: ${item}`);
      }
      seenSkills.add(normalized);
    }
  });

  return failures;
}
