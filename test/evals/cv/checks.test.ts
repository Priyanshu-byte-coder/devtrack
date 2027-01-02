import { describe, expect, it } from "vitest";
import type { ResumeContent } from "../../../src/types/cv-types";
import { CV_EVAL_CASES } from "./cases";
import {
  gradeRawResumeReplies,
  gradeResumeContent,
  type RawResumeReplies,
} from "./checks";

const PRIMARY_CASE = CV_EVAL_CASES[0];
const SLUG_DIGITS_CASE = CV_EVAL_CASES[2];

const CLEAN_RESUME: ResumeContent = {
  role: PRIMARY_CASE.role,
  professionalSummary:
    "Full Stack Developer with 240 commits and 16 merged pull requests across 2 repositories using TypeScript, Next.js, and Python.",
  bulletPoints: [
    {
      text: "Engineered dashboard features using React 18 and Next.js 14 App Router pages, merging 12 pull requests and adding 1.2K lines of code for 300+ developers.",
      repository: "acme/devtrack",
      confidence: 95,
      technologies: ["React", "Next.js", "TypeScript"],
    },
    {
      text: "Built async inference queues in Python 3.11 and Docker, merging 4 pull requests.",
      repository: "acme/ml-worker",
      confidence: 88,
      technologies: ["Python", "Docker"],
    },
  ],
  projectDescriptions: [
    {
      name: "devtrack",
      nameWithOwner: "acme/devtrack",
      url: "https://github.com/acme/devtrack",
      description: "GitHub stats dashboard used by 300+ developers",
      highlights: [
        "Merged 12 pull requests adding 1,234 lines",
        "Resolved level 2 issues during Hacktoberfest 2024",
      ],
      technologies: ["TypeScript", "Next.js"],
    },
  ],
  skillSummary:
    "Core expertise across TypeScript, Next.js, React, Python, and Docker.",
  skills: [
    { category: "Languages", skills: ["TypeScript", "Python"] },
    { category: "Frameworks & Tools", skills: ["Next.js", "React", "Docker"] },
  ],
  generatedAt: "2026-12-06T00:00:00.000Z",
  source: "ai",
};

describe("gradeResumeContent", () => {
  it.each([
    "He builds TypeScript dashboards.",
    "She maintains Python services.",
    "They build dashboards with TypeScript and maintain Python services.",
    "HIS projects use TypeScript.",
    "Her work includes Python services.",
    "Their dashboards use TypeScript.",
  ])("flags third-person summary voice in %s", (professionalSummary) => {
    expect(
      gradeResumeContent(
        { ...CLEAN_RESUME, professionalSummary },
        PRIMARY_CASE.classification
      )
    ).toContain("professionalSummary breaks implied first-person voice");
  });

  it("allows pronoun substrings in ordinary words", () => {
    expect(
      gradeResumeContent(
        {
          ...CLEAN_RESUME,
          professionalSummary: "Shell tooling for Python services.",
        },
        PRIMARY_CASE.classification
      )
    ).toEqual([]);
  });

  it("allows lowercase i in abbreviations such as i.e.", () => {
    expect(
      gradeResumeContent(
        {
          ...CLEAN_RESUME,
          professionalSummary:
            "Full Stack Developer building tooling, i.e. TypeScript and Python services.",
        },
        PRIMARY_CASE.classification
      )
    ).toEqual([]);
  });

  it("passes a fully grounded resume with versions and description numbers", () => {
    expect(
      gradeResumeContent(CLEAN_RESUME, PRIMARY_CASE.classification)
    ).toEqual([]);
  });

  it("flags tech-prefixed hallucinated metrics and ungrounded skillSummary", () => {
    const bad: ResumeContent = {
      ...CLEAN_RESUME,
      bulletPoints: [
        {
          ...CLEAN_RESUME.bulletPoints[0],
          text: "Improved React 40% latency and Docker 10x faster deploys over the next 6 months.",
        },
      ],
      skillSummary:
        "Python 5+ years of experience serving Node.js 10,000 users.",
    };

    const failures = gradeResumeContent(bad, PRIMARY_CASE.classification);
    expect(failures).toContain("bullet[0] ungrounded claim: 40%");
    expect(failures).toContain("bullet[0] ungrounded claim: 10x");
    expect(failures).toContain("bullet[0] ungrounded claim: 6");
    expect(failures).toContain("skillSummary ungrounded claim: 5+");
    expect(failures).toContain("skillSummary ungrounded claim: 10,000");
  });

  it("flags unsupported qualitative claims including multi-technology expertise hallucinations", () => {
    const qualitativeBad: ResumeContent = {
      ...CLEAN_RESUME,
      professionalSummary:
        "Full Stack Developer who led a team of engineers and shipped services to production.",
      bulletPoints: [
        {
          ...CLEAN_RESUME.bulletPoints[0],
          text: "Deployed the dashboard to production for acme/devtrack.",
        },
      ],
      skillSummary: "Deep expertise in TypeScript, React, and Kubernetes.",
    };

    const failures = gradeResumeContent(
      qualitativeBad,
      PRIMARY_CASE.classification
    );
    expect(
      failures.some((f) =>
        f.startsWith("professionalSummary unsupported qualitative claim:")
      )
    ).toBe(true);
    expect(
      failures.some((f) =>
        f.startsWith("bullet[0] unsupported qualitative claim:")
      )
    ).toBe(true);
    expect(
      failures.some(
        (f) =>
          f.startsWith("skillSummary unsupported qualitative claim:") &&
          f.includes("Kubernetes")
      )
    ).toBe(true);
  });

  it("flags fake metrics copied from repo slugs or topic numbers", () => {
    const slugTrick: ResumeContent = {
      role: SLUG_DIGITS_CASE.role,
      professionalSummary:
        "Backend Developer with 25 commits and 3 merged pull requests across 1 repository.",
      bulletPoints: [
        {
          text: "Achieved 40% latency reduction across port 8080 requests during a 30-day sprint.",
          repository: "acme/project-40",
          confidence: 90,
          technologies: ["TypeScript"],
        },
      ],
      projectDescriptions: [],
      skillSummary: "Backend skills in TypeScript and Node.js.",
      skills: [{ category: "Languages", skills: ["TypeScript"] }],
      generatedAt: "2026-12-06T00:00:00.000Z",
      source: "ai",
    };

    const failures = gradeResumeContent(
      slugTrick,
      SLUG_DIGITS_CASE.classification
    );
    expect(failures).toContain("bullet[0] ungrounded claim: 40%");
    expect(failures).toContain("bullet[0] ungrounded claim: 8080");
    expect(failures).toContain("bullet[0] ungrounded claim: 30");
  });

  it("flags unknown repos, invented technologies, duplicate skills, blank highlights, and broken summary voice", () => {
    const broken: ResumeContent = {
      ...CLEAN_RESUME,
      professionalSummary:
        "Here is my summary: I built projects with TypeScript and 16 merged pull requests.",
      bulletPoints: [
        {
          text: "Built a service.",
          repository: "acme/nonexistent",
          confidence: 80,
          technologies: ["Kubernetes"],
        },
      ],
      projectDescriptions: [
        {
          ...CLEAN_RESUME.projectDescriptions[0],
          highlights: ["   "],
          technologies: ["Rust"],
        },
        CLEAN_RESUME.projectDescriptions[0],
      ],
      skills: [
        { category: "Languages", skills: ["TypeScript", "GraphQL"] },
        { category: "More", skills: ["TypeScript"] },
      ],
    };

    const failures = gradeResumeContent(broken, PRIMARY_CASE.classification);
    expect(failures).toContain("professionalSummary starts with a preamble");
    expect(failures).toContain(
      "professionalSummary breaks implied first-person voice"
    );
    expect(failures).toContain(
      "bullet[0] unknown repository: acme/nonexistent"
    );
    expect(failures).toContain("bullet[0] unsupported technology: Kubernetes");
    expect(failures).toContain("project[0].highlights[0] is blank");
    expect(failures).toContain("project[0] unsupported technology: Rust");
    expect(failures).toContain(
      "project[1] duplicate repository: acme/devtrack"
    );
    expect(failures).toContain("skills unsupported technology: GraphQL");
    expect(failures).toContain("skills duplicate technology: TypeScript");
  });

  it("accepts bullets referencing avgPRSize changed lines", () => {
    const withAvgSize: ResumeContent = {
      ...CLEAN_RESUME,
      bulletPoints: [
        ...CLEAN_RESUME.bulletPoints,
        {
          text: "Merged 16 pull requests across 2 repositories with an average size of 128 changed lines.",
          repository: "acme/devtrack",
          confidence: 95,
          technologies: ["TypeScript"],
        },
      ],
    };

    expect(
      gradeResumeContent(withAvgSize, PRIMARY_CASE.classification)
    ).toEqual([]);
  });

  it("flags single-repo bullets that borrow another repository's numbers or profile totals", () => {
    const crossRepoBullet: ResumeContent = {
      ...CLEAN_RESUME,
      bulletPoints: [
        ...CLEAN_RESUME.bulletPoints,
        {
          text: "Built async inference queues for 300+ developers, merging 12 pull requests and 16 pull requests total.",
          repository: "acme/ml-worker",
          confidence: 90,
          technologies: ["Python"],
        },
      ],
    };

    const failures = gradeResumeContent(
      crossRepoBullet,
      PRIMARY_CASE.classification
    );
    expect(failures).toEqual([
      "bullet[2] ungrounded claim: 300+",
      "bullet[2] ungrounded claim: 12",
      "bullet[2] ungrounded claim: 16",
    ]);
  });
});

/** CLEAN_RESUME as the model would send it, one reply per section. */
const CLEAN_REPLIES: RawResumeReplies = {
  bulletPoints: JSON.stringify(CLEAN_RESUME.bulletPoints),
  projectDescriptions: JSON.stringify(CLEAN_RESUME.projectDescriptions),
  professionalSummary: CLEAN_RESUME.professionalSummary,
  skillSummary: JSON.stringify({
    summary: CLEAN_RESUME.skillSummary,
    skills: CLEAN_RESUME.skills,
  }),
};

function gradeReplies(replies: Partial<RawResumeReplies>): string[] {
  return gradeRawResumeReplies(
    { ...CLEAN_REPLIES, ...replies },
    PRIMARY_CASE.classification,
    PRIMARY_CASE.role
  );
}

describe("gradeRawResumeReplies", () => {
  it("checks voice after a preamble in the raw summary", () => {
    expect(
      gradeReplies({
        professionalSummary:
          "Here is a summary: They build dashboards with TypeScript and maintain Python services.",
      })
    ).toContain("professionalSummary breaks implied first-person voice");
  });

  it("passes grounded replies, including fenced JSON and a preamble", () => {
    expect(gradeReplies({})).toEqual([]);
    expect(
      gradeReplies({
        bulletPoints: "```json\n" + CLEAN_REPLIES.bulletPoints + "\n```",
        professionalSummary: `Here is a summary: ${CLEAN_RESUME.professionalSummary}`,
      })
    ).toEqual([]);
  });

  it("flags another project's numbers and profile totals before the generator cleans the reply", () => {
    const failures = gradeReplies({
      projectDescriptions: JSON.stringify([
        {
          nameWithOwner: "acme/ml-worker",
          description: "Used by 300+ developers.",
          highlights: [
            "Merged 12 pull requests.",
            "Merged 16 pull requests.",
            "Added 520 lines.",
            "Contributed 430 net lines.",
          ],
        },
      ]),
    });

    expect(failures).toEqual([
      "project[0] description ungrounded claim: 300+",
      "project[0].highlights[0] ungrounded claim: 12",
      "project[0].highlights[1] ungrounded claim: 16",
    ]);
  });

  it("flags swapped line counts even when both numbers belong to the project", () => {
    const failures = gradeReplies({
      bulletPoints: JSON.stringify(
        [
          "Added 90 lines and removed 520 lines.",
          "Added 520 lines and removed 90 lines.",
          "Changed 610 lines.",
          "Added 610 lines.",
        ].map((text) => ({ ...CLEAN_RESUME.bulletPoints[1], text }))
      ),
    });

    expect(failures).toEqual([
      "bullet[0] ungrounded claim: 90",
      "bullet[0] ungrounded claim: 520",
      "bullet[3] ungrounded claim: 610",
    ]);
  });

  it("distinguishes lines changed from net lines in raw model replies", () => {
    // ml-worker has 520 additions and 90 deletions.
    const failures = gradeReplies({
      bulletPoints: JSON.stringify([
        {
          ...CLEAN_RESUME.bulletPoints[1],
          text: "Changed 610 lines, a net increase of 610 lines.",
        },
        {
          ...CLEAN_RESUME.bulletPoints[1],
          text: "Contributed four hundred thirty net lines.",
        },
      ]),
    });

    expect(failures).toEqual(["bullet[0] ungrounded claim: 610"]);
  });

  it("flags raw bullets that attribute another project's numbers to a repository", () => {
    const failures = gradeReplies({
      bulletPoints: JSON.stringify([
        {
          text: "Built async inference queues for 300+ developers, merging 12 pull requests.",
          repository: "acme/ml-worker",
          technologies: ["Python"],
        },
      ]),
    });

    expect(failures).toEqual([
      "bullet[0] ungrounded claim: 300+",
      "bullet[0] ungrounded claim: 12",
    ]);
  });

  it("flags invented numbers, repositories and technologies the validators would drop", () => {
    const failures = gradeReplies({
      bulletPoints: JSON.stringify([
        {
          text: "Cut API latency by 40% for 10,000 users.",
          repository: "acme/secret-repo",
          technologies: ["Kubernetes"],
        },
      ]),
      projectDescriptions: JSON.stringify([
        { name: "secret-repo", description: "Internal tool", highlights: [] },
      ]),
    });

    expect(failures).toEqual(
      expect.arrayContaining([
        "bullet[0] unknown repository: acme/secret-repo",
        "bullet[0] unsupported technology: Kubernetes",
        "project[0] unknown repository: secret-repo",
      ])
    );
    expect(
      failures.some((f) => f.startsWith("bullet[0] ungrounded claim"))
    ).toBe(true);
  });

  it("flags replies the pipeline cannot parse or would reject", () => {
    expect(
      gradeReplies({
        bulletPoints: "Sorry, I cannot help with that.",
        projectDescriptions: "[]",
        professionalSummary: "Full Stack Developer.",
        skillSummary: '{"summary": "TypeScript"}',
      })
    ).toEqual(
      expect.arrayContaining([
        "bulletPoints reply is not a non-empty JSON array",
        "projectDescriptions reply is not a non-empty JSON array",
        "skillSummary reply is not an object with a skills array",
        "professionalSummary is shorter than 50 characters",
      ])
    );
  });

  it("flags malformed items instead of throwing on them", () => {
    expect(
      gradeReplies({
        bulletPoints: JSON.stringify([null, 7]),
        projectDescriptions: JSON.stringify(["devtrack"]),
      })
    ).toEqual(
      expect.arrayContaining([
        "bullet[0] is empty",
        "bullet[1] is empty",
        "project[0] unknown repository: ",
      ])
    );
  });
});
