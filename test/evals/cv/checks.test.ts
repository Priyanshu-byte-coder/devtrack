import { describe, expect, it } from "vitest";
import type { ResumeContent } from "../../../src/types/cv-types";
import { CV_CASES } from "./cases";
import { gradeResumeContent } from "./checks";

const BASE_CASE = CV_CASES[0];

const GOOD_RESUME: ResumeContent = {
  role: BASE_CASE.role,
  professionalSummary:
    "Full Stack Developer specializing in TypeScript, Next.js, and Python backend workers across 2 repositories, with 180 commits and 16 merged pull requests.",
  bulletPoints: [
    {
      text: "Engineered Next.js analytics dashboard features in TypeScript, merging 12 pull requests and adding 1,234 lines of code in acme/devtrack.",
      repository: "acme/devtrack",
      confidence: 95,
      technologies: ["TypeScript", "Next.js"],
    },
    {
      text: "Built containerized telemetry workers with Python and Docker, shipping React 18 UI integrations across 2 repositories.",
      repository: "sync-worker",
      confidence: 90,
      technologies: ["Python", "Docker", "React"],
    },
  ],
  projectDescriptions: [
    {
      name: "devtrack",
      nameWithOwner: "acme/devtrack",
      url: "https://github.com/acme/devtrack",
      description:
        "Developer analytics dashboard built with TypeScript and Next.js.",
      highlights: [
        "Merged 12 pull requests adding 1,234 lines of code",
        "Enforced API rate limits across core endpoints",
      ],
      technologies: ["TypeScript", "Next.js", "React"],
    },
  ],
  skillSummary:
    "Technical skills spanning 5 technologies including TypeScript, Python, Next.js, React, and Docker.",
  skills: [
    { category: "Languages", skills: ["TypeScript", "Python"] },
    { category: "Frameworks", skills: ["Next.js", "React"] },
    { category: "Tools", skills: ["Docker"] },
  ],
  generatedAt: "2026-12-01T00:00:00.000Z",
  source: "ai",
};

describe("gradeResumeContent", () => {
  it("passes a grounded resume matching classification data", () => {
    expect(gradeResumeContent(GOOD_RESUME, BASE_CASE.classification)).toEqual(
      []
    );
  });

  it("handles digits inside repository names cleanly", () => {
    const digitsCase = CV_CASES[1];
    const resume: ResumeContent = {
      role: digitsCase.role,
      professionalSummary:
        "Backend Developer experienced with Go and PostgreSQL services across log4j-2048, authoring 48 commits and 5 merged pull requests.",
      bulletPoints: [
        {
          text: "Implemented PostgreSQL storage batching in log4j-2048 using Go, merging 5 pull requests and adding 820 lines.",
          repository: "log4j-2048",
          confidence: 92,
          technologies: ["Go", "PostgreSQL"],
        },
      ],
      projectDescriptions: [
        {
          name: "log4j-2048",
          nameWithOwner: "acme/log4j-2048",
          url: "https://github.com/acme/log4j-2048",
          description: "Structured log collector written in Go.",
          highlights: ["Merged 5 pull requests adding 820 lines"],
          technologies: ["Go", "PostgreSQL"],
        },
      ],
      skillSummary: "Core backend skills in Go and PostgreSQL.",
      skills: [
        { category: "Languages", skills: ["Go"] },
        { category: "Tools", skills: ["PostgreSQL"] },
      ],
      generatedAt: "2026-12-01T00:00:00.000Z",
      source: "ai",
    };

    expect(gradeResumeContent(resume, digitsCase.classification)).toEqual([]);
  });

  it.each([
    [
      "hallucinated experience in skillSummary",
      {
        ...GOOD_RESUME,
        skillSummary:
          "Technical skills backed by 5+ years of production experience across 10,000 users.",
      },
      "skillSummary has ungrounded claims: 5+, 10,000",
    ],
    [
      "ungrounded percentage in bullet",
      {
        ...GOOD_RESUME,
        bulletPoints: [
          {
            ...GOOD_RESUME.bulletPoints[0],
            text: "Reduced API latency by 40% across acme/devtrack.",
          },
        ],
      },
      "bullet[0] has ungrounded claims: 40%",
    ],
    [
      "ungrounded claim in professionalSummary",
      {
        ...GOOD_RESUME,
        professionalSummary:
          "Full Stack Developer with 6+ years of experience shipping scalable TypeScript and Next.js web apps.",
      },
      "professionalSummary has ungrounded claims: 6+",
    ],
    [
      "first-person pronoun in professionalSummary",
      {
        ...GOOD_RESUME,
        professionalSummary:
          "I built TypeScript and Next.js analytics apps across 2 repositories with 180 commits and 16 merged pull requests.",
      },
      "professionalSummary uses first or third person pronouns",
    ],
    [
      "unknown technology in skills",
      {
        ...GOOD_RESUME,
        skills: [{ category: "Languages", skills: ["TypeScript", "Rust"] }],
      },
      "skills[0] references unknown technology: Rust",
    ],
    [
      "unknown repository in bullet",
      {
        ...GOOD_RESUME,
        bulletPoints: [
          { ...GOOD_RESUME.bulletPoints[0], repository: "acme/secret-repo" },
        ],
      },
      "bullet[0] references unknown repository: acme/secret-repo",
    ],
    [
      "duplicate project repository",
      {
        ...GOOD_RESUME,
        projectDescriptions: [
          GOOD_RESUME.projectDescriptions[0],
          GOOD_RESUME.projectDescriptions[0],
        ],
      },
      "duplicate project repository: acme/devtrack",
    ],
  ])("flags %s", (_label, resume, expectedFailure) => {
    expect(gradeResumeContent(resume, BASE_CASE.classification)).toContain(
      expectedFailure
    );
  });
});
