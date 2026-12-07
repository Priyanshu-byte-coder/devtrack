import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ContributionClassification } from "@/types/cv-types";
import {
  buildGroundingFacts,
  findUngroundedClaims,
} from "@/lib/cv/cv-grounding";
import {
  skillFaithfulnessCases,
  SKILL_FAITHFULNESS_CASES,
} from "./cv-skill-faithfulness-cases";

const mocks = vi.hoisted(() => ({ groqChatCompletion: vi.fn() }));

vi.mock("@/lib/groq", () => ({
  groqChatCompletion: mocks.groqChatCompletion,
}));

import { generateResumeContent } from "@/lib/cv/cv-ai-generator";

const classification: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 1,
      },
      {
        name: "Python",
        confidence: "high",
        source: "language",
        occurrences: 1,
      },
    ],
    frameworks: [
      { name: "Next.js", confidence: "high", source: "topic", occurrences: 1 },
      {
        name: "React",
        confidence: "high",
        source: "file_path",
        occurrences: 1,
      },
    ],
    tools: [],
  },
  domains: [{ domain: "Frontend", score: 80, evidence: [] }],
  primaryDomain: "Frontend",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "acme/devtrack",
      url: "https://github.com/acme/devtrack",
      description: "GitHub stats dashboard used by 300+ developers",
      detectedDomains: ["Frontend"],
      languages: ["TypeScript"],
      topics: ["nextjs"],
      complexity: "high",
      prsMerged: 12,
      totalAdditions: 1234,
      totalDeletions: 210,
      relevanceByRole: { "Frontend Developer": 90 },
    },
    {
      name: "pixel-bot",
      nameWithOwner: "acme/pixel-bot",
      url: "https://github.com/acme/pixel-bot",
      description: "Discord bot",
      detectedDomains: ["Backend"],
      languages: ["Python"],
      topics: [],
      complexity: "low",
      prsMerged: 3,
      totalAdditions: 450,
      totalDeletions: 40,
      relevanceByRole: { "Frontend Developer": 40 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 15,
    totalCommits: 230,
    totalAdditions: 1684,
    totalDeletions: 250,
    totalReposContributed: 2,
    totalIssues: 4,
    totalReviews: 6,
    avgPRSize: 129,
    topLanguages: ["TypeScript", "Python"],
  },
  generatedAt: "2026-12-01T00:00:00.000Z",
};

// Replies of the kind the model sends back. The prompt's honesty rules ask
// it not to invent numbers, but nothing checked the text it returned.
const BULLETS = [
  {
    text: "Engineered a Next.js dashboard in TypeScript, merging 12 pull requests and adding 1.2K lines of code.",
    repository: "devtrack",
    technologies: ["Next.js", "TypeScript"],
    confidence: 95,
  },
  {
    text: "Optimized rendering with React 18, cutting page load time by 40%.",
    repository: "devtrack",
    technologies: ["React"],
    confidence: 90,
  },
  {
    text: "Scaled the dashboard to serve 10,000 active users.",
    repository: "devtrack",
    technologies: [],
    confidence: 85,
  },
  {
    text: "Merged 45 pull requests across 2 repositories.",
    repository: "acme/devtrack",
    technologies: [],
    confidence: 90,
  },
  {
    text: "Grew the dashboard's audience to 300+ developers.",
    repository: "devtrack",
    technologies: [],
    confidence: 80,
  },
  {
    text: "Built a Discord bot in Python, merging 3 pull requests.",
    repository: "pixel-bot",
    technologies: ["Python"],
    confidence: 90,
  },
  {
    // The example from the prompt, copied onto a repo the user doesn't have.
    text: "Engineered a responsive dashboard component using React and TypeScript, merging 4 pull requests and adding 1,200 lines of code.",
    repository: "repo-name",
    technologies: ["React", "TypeScript"],
    confidence: 95,
  },
  {
    text: "Reviewed pull requests across 2 repositories.",
    repository: "various",
    technologies: [],
    confidence: 70,
  },
];

const PROJECTS = [
  {
    name: "devtrack",
    nameWithOwner: "acme/devtrack",
    url: "https://github.com/acme/devtrack",
    description: "A dashboard trusted by 5,000 engineers.",
    highlights: [
      "Merged 12 pull requests adding 1,234 lines",
      "Reduced bundle size by 35%",
      "Built reusable Vue 3 components",
    ],
    technologies: ["Next.js"],
  },
];

const SUMMARY =
  "Frontend developer with 5+ years of experience, 230 commits and 15 merged pull requests across 2 repositories.";

function reply(content: string) {
  return new Response(JSON.stringify({ choices: [{ message: { content } }] }), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

describe("generateResumeContent: numbers must come from the user's data", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mocks.groqChatCompletion.mockImplementation(
      async ({ messages }: { messages: Array<{ content: string }> }) => {
        const prompt = messages[0].content;
        if (prompt.includes("resume bullet points"))
          return reply(JSON.stringify(BULLETS));
        if (prompt.includes("project descriptions"))
          return reply(JSON.stringify(PROJECTS));
        if (prompt.includes("professional summary")) return reply(SUMMARY);
        return reply(
          JSON.stringify({
            summary: "Strong TypeScript and Python skills.",
            skills: [{ category: "Languages", skills: ["TypeScript"] }],
          })
        );
      }
    );
  });

  it("drops bullets whose numbers aren't in the data and keeps the rest", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );
    const texts = content.bulletPoints.map((b) => b.text);

    expect(texts).toEqual([
      BULLETS[0].text,
      BULLETS[4].text,
      BULLETS[5].text,
      BULLETS[7].text,
    ]);
  });

  it("doesn't credit a bullet about an unknown repo to the top repo", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );
    const general = content.bulletPoints.find((b) =>
      b.text.startsWith("Reviewed")
    );

    expect(general?.repository).toBe("");
  });

  it("drops invented project highlights and descriptions", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );
    const [project] = content.projectDescriptions;

    expect(project.highlights).toEqual([
      "Merged 12 pull requests adding 1,234 lines",
      "Built reusable Vue 3 components",
    ]);
    expect(project.description).toBe(
      "GitHub stats dashboard used by 300+ developers"
    );
  });

  it("falls back to the rule-based summary when it invents experience", async () => {
    const content = await generateResumeContent(
      classification,
      "Frontend Developer"
    );

    expect(content.professionalSummary).not.toContain("5+ years");
    expect(content.professionalSummary).toContain(
      "230 commits and 15 merged pull requests"
    );
  });
});

const GROUNDED_PROFESSIONAL_SUMMARY =
  "Frontend developer who contributed 230 commits and 15 merged pull requests across 2 repositories using TypeScript.";

const FALLBACK_SKILL_SUMMARY =
  "Technical skills spanning 4 technologies including TypeScript, Python, Next.js, React.";

const FALLBACK_SKILLS = [
  { category: "Languages", skills: ["TypeScript", "Python"] },
  { category: "Frameworks & Libraries", skills: ["Next.js", "React"] },
];

function skillReply(summary: string, skillNames: string[]) {
  return reply(
    JSON.stringify({
      summary,
      skills: [{ category: "Languages", skills: skillNames }],
    })
  );
}

/**
 * Other sections stay grounded so `source` changes only because of the
 * skill paragraph. `source: "ai"` means every section, including skills,
 * kept `usedFallback` false.
 */
function mockGroundedResume(
  skillSummary: string,
  skillNames: string[] = ["TypeScript", "Python", "Kubernetes"]
) {
  mocks.groqChatCompletion.mockImplementation(
    async ({ messages }: { messages: Array<{ content: string }> }) => {
      const prompt = messages[0].content;
      if (prompt.includes("resume bullet points")) {
        return reply(
          JSON.stringify([
            {
              text: "Built a typed dashboard in TypeScript.",
              repository: "acme/devtrack",
              technologies: ["TypeScript"],
              confidence: 90,
            },
          ])
        );
      }
      if (prompt.includes("project descriptions")) {
        return reply(
          JSON.stringify([
            {
              name: "devtrack",
              nameWithOwner: "acme/devtrack",
              description: "GitHub stats dashboard used by 300+ developers",
              highlights: ["Merged 12 pull requests"],
              technologies: ["TypeScript"],
            },
          ])
        );
      }
      if (prompt.includes("professional summary")) {
        return reply(GROUNDED_PROFESSIONAL_SUMMARY);
      }
      return skillReply(skillSummary, skillNames);
    }
  );
}

async function resumeWithSkillSummary(summary: string, skillNames?: string[]) {
  mockGroundedResume(summary, skillNames);
  return generateResumeContent(classification, "Frontend Developer");
}

describe("skill summary faithfulness", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it.each(
    skillFaithfulnessCases("quantity").filter((item) => !item.quantityGrounded)
  )("replaces an ungrounded skill summary: $id", async ({ summary }) => {
    const content = await resumeWithSkillSummary(summary);

    expect(content.skillSummary).toBe(FALLBACK_SKILL_SUMMARY);
    expect(content.skillSummary).not.toBe(summary);
    expect(content.skills).toEqual([
      { category: "Languages", skills: ["TypeScript", "Python"] },
    ]);
    expect(content.source).toBe("fallback");
  });

  it("keeps a grounded skill summary and marks the resume as AI", async () => {
    const content = await resumeWithSkillSummary(
      "Strong TypeScript and Python skills."
    );

    expect(content.skillSummary).toBe("Strong TypeScript and Python skills.");
    expect(content.skills).toEqual([
      { category: "Languages", skills: ["TypeScript", "Python"] },
    ]);
    expect(content.professionalSummary).toBe(GROUNDED_PROFESSIONAL_SUMMARY);
    expect(content.source).toBe("ai");
  });

  it("trims a padded grounded summary instead of replacing it", async () => {
    const padded = skillFaithfulnessCases("shape").find(
      (item) => item.id === "padded-grounded"
    )!;
    const content = await resumeWithSkillSummary(padded.summary);

    expect(content.skillSummary).toBe("Strong TypeScript and Python skills.");
    expect(content.source).toBe("ai");
  });

  it.each(["empty", "whitespace"] as const)(
    "uses the full rule-based section when the summary is %s",
    async (id) => {
      const item = skillFaithfulnessCases("shape").find(
        (candidate) => candidate.id === id
      )!;
      const content = await resumeWithSkillSummary(item.summary);

      expect(content.skillSummary).toBe(FALLBACK_SKILL_SUMMARY);
      expect(content.skills).toEqual(FALLBACK_SKILLS);
      expect(content.source).toBe("fallback");
    }
  );

  it("drops unknown tool names and still keeps a grounded paragraph", async () => {
    const content = await resumeWithSkillSummary("Strong TypeScript skills.", [
      "TypeScript",
      "Kubernetes",
      "Terraform",
      "AWS",
    ]);

    expect(content.skillSummary).toBe("Strong TypeScript skills.");
    expect(content.skills).toEqual([
      { category: "Languages", skills: ["TypeScript"] },
    ]);
    expect(content.source).toBe("ai");
  });

  it("uses the full rule-based section when every skill name is unknown", async () => {
    const content = await resumeWithSkillSummary("Strong TypeScript skills.", [
      "Kubernetes",
      "Terraform",
      "AWS",
    ]);

    expect(content.skillSummary).toBe(FALLBACK_SKILL_SUMMARY);
    expect(content.skills).toEqual(FALLBACK_SKILLS);
    expect(content.source).toBe("fallback");
  });

  it("keeps the rule-based paragraph after a rejection", async () => {
    const content = await resumeWithSkillSummary("Led a team of 15 engineers.");

    expect(content.skillSummary).toBe(FALLBACK_SKILL_SUMMARY);
    expect(
      findUngroundedClaims(
        content.skillSummary,
        buildGroundingFacts(classification)
      )
    ).toEqual([]);
  });
});

describe("skill summary faithfulness cases", () => {
  const facts = buildGroundingFacts(classification);
  const quantityCases = skillFaithfulnessCases("quantity");

  it.each(quantityCases)(
    "$id quantity grounded=$quantityGrounded",
    ({ summary, quantityGrounded }) => {
      const ungrounded = findUngroundedClaims(summary, facts);
      expect(ungrounded.length === 0).toBe(quantityGrounded);
    }
  );

  it.each(skillFaithfulnessCases("technology"))(
    "$id is outside numerical grounding",
    ({ summary }) => {
      expect(findUngroundedClaims(summary, facts)).toEqual([]);
    }
  );

  it("computes quantity-track metrics from the checker", () => {
    let truePositive = 0;
    let trueNegative = 0;
    let falsePositive = 0;
    let falseNegative = 0;

    for (const item of quantityCases) {
      const flagged = findUngroundedClaims(item.summary, facts).length > 0;
      const shouldFlag = !item.quantityGrounded;
      if (shouldFlag && flagged) truePositive += 1;
      else if (!shouldFlag && !flagged) trueNegative += 1;
      else if (!shouldFlag && flagged) falsePositive += 1;
      else falseNegative += 1;
    }

    const total = truePositive + trueNegative + falsePositive + falseNegative;
    const predictedPositive = truePositive + falsePositive;
    const actualPositive = truePositive + falseNegative;
    const actualNegative = trueNegative + falsePositive;
    const precision = predictedPositive ? truePositive / predictedPositive : 0;
    const recall = actualPositive ? truePositive / actualPositive : 0;
    const f1 =
      precision + recall === 0
        ? 0
        : (2 * precision * recall) / (precision + recall);
    const accuracy = total ? (truePositive + trueNegative) / total : 0;
    const falseAcceptanceRate = actualPositive
      ? falseNegative / actualPositive
      : 0;
    const falseRejectionRate = actualNegative
      ? falsePositive / actualNegative
      : 0;

    expect(total).toBe(quantityCases.length);
    expect(total).toBeLessThan(SKILL_FAITHFULNESS_CASES.length);
    expect(truePositive).toBeGreaterThan(0);
    expect(trueNegative).toBeGreaterThan(0);
    expect(accuracy).toBe((truePositive + trueNegative) / total);
    expect(precision).toBe(
      predictedPositive ? truePositive / predictedPositive : 0
    );
    expect(recall).toBe(actualPositive ? truePositive / actualPositive : 0);
    expect(falseAcceptanceRate).toBe(
      actualPositive ? falseNegative / actualPositive : 0
    );
    expect(falseRejectionRate).toBe(
      actualNegative ? falsePositive / actualNegative : 0
    );
    expect(f1).toBe(
      precision + recall === 0
        ? 0
        : (2 * precision * recall) / (precision + recall)
    );
  });
});
