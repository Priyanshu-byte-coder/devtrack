import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateResumeContent } from "@/lib/cv/cv-ai-generator";
import type { ContributionClassification } from "@/types/cv-types";

const fetchMock = vi.fn<typeof fetch>();
const role = "Backend Developer";
const classification: ContributionClassification = {
  primaryDomain: "Backend",
  domains: [],
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 1,
      },
    ],
    frameworks: [],
    tools: [],
  },
  repositoryAnalyses: [
    {
      name: "test-project",
      nameWithOwner: "owner/test-project",
      url: "https://github.com/owner/test-project",
      description: "An API project",
      detectedDomains: ["Backend"],
      languages: ["TypeScript"],
      topics: [],
      complexity: "low",
      prsMerged: 2,
      totalAdditions: 20,
      totalDeletions: 5,
      relevanceByRole: { [role]: 80 },
    },
  ],
  contributionScores: {
    totalPRsMerged: 2,
    totalCommits: 3,
    totalAdditions: 20,
    totalDeletions: 5,
    totalReposContributed: 1,
    totalIssues: 0,
    totalReviews: 0,
    avgPRSize: 12.5,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-05T00:00:00.000Z",
};

const bullet = "Developed an API in TypeScript.";
const project = "Built a TypeScript API.";
const professionalSummary =
  "Backend developer with hands-on TypeScript experience and two merged pull requests.";
const skillSummary = "Builds APIs with TypeScript.";
const fallbackSkillSummary =
  "Technical skills spanning 1 technology including TypeScript.";
const skills = [{ category: "Languages", skills: ["TypeScript"] }];
const validSkills = JSON.stringify({ summary: skillSummary, skills });

function groqReply(content: string) {
  return Response.json({ choices: [{ message: { content } }] });
}

function mockValidSections(skillReply = validSkills) {
  fetchMock
    .mockResolvedValueOnce(
      groqReply(
        "```json\n" +
          JSON.stringify([
            {
              text: ` ${bullet} `,
              repository: "invented-repo",
              technologies: ["TypeScript", "COBOL"],
              confidence: 120,
            },
          ]) +
          "\n```"
      )
    )
    .mockResolvedValueOnce(
      groqReply(
        JSON.stringify([
          { name: "invented-repo", description: "Invented project." },
          {
            name: "test-project",
            url: "https://example.com/invented-url",
            description: project,
            technologies: ["TypeScript", "COBOL"],
          },
        ])
      )
    )
    .mockResolvedValueOnce(
      groqReply(`Here is a summary:\n"${professionalSummary}"`)
    )
    .mockResolvedValueOnce(groqReply(skillReply));
}

describe("generateResumeContent", () => {
  beforeEach(() => {
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.stubEnv("GROQ_API_KEY", "test-key");
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.useRealTimers();
  });

  it("cleans and validates AI content from all four sections", async () => {
    mockValidSections(
      JSON.stringify({
        summary: `  Here is a skill summary:\n**Skills Summary**\n“${skillSummary}”  `,
        skills: [{ category: "Languages", skills: ["TypeScript", "COBOL"] }],
      })
    );

    const resume = await generateResumeContent(classification, role);

    expect(resume).toMatchObject({
      role,
      source: "ai",
      professionalSummary,
      skillSummary,
      skills,
      bulletPoints: [
        {
          text: bullet,
          repository: "test-project",
          confidence: 100,
          technologies: ["TypeScript"],
        },
      ],
      projectDescriptions: [
        {
          name: "test-project",
          url: "https://github.com/owner/test-project",
          description: project,
          technologies: ["TypeScript"],
        },
      ],
    });
  });

  it("aborts one stalled Groq request at 15 seconds and retains successful parallel sections", async () => {
    vi.useFakeTimers();
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation((ms) => {
        const controller = new AbortController();
        setTimeout(
          () => controller.abort(new DOMException("Timed out", "TimeoutError")),
          ms
        );
        return controller.signal;
      });
    fetchMock.mockImplementationOnce(async (_url, init) => {
      const { signal } = init ?? {};
      if (!signal) throw new Error("Missing timeout signal");
      return new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      });
    });
    fetchMock
      .mockResolvedValueOnce(
        groqReply(
          JSON.stringify([{ name: "test-project", description: project }])
        )
      )
      .mockResolvedValueOnce(groqReply(professionalSummary))
      .mockResolvedValueOnce(groqReply(validSkills));

    const completed = vi.fn();
    const pending = generateResumeContent(classification, role).then(
      (resume) => {
        completed(resume);
        return resume;
      }
    );

    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(timeout.mock.calls).toEqual([
      [15_000],
      [15_000],
      [15_000],
      [15_000],
    ]);
    await vi.advanceTimersByTimeAsync(14_999);
    expect(completed).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);

    const resume = await pending;
    expect(resume).toMatchObject({
      source: "fallback",
      professionalSummary,
      skillSummary,
      projectDescriptions: [{ description: project }],
    });
    expect(resume.bulletPoints[0]?.text).toBe(
      "Contributed 2 merged pull requests to test-project, adding 20 lines in TypeScript."
    );
  });

  it("falls back on network errors, HTTP failures, malformed JSON and invalid text", async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError("Network failure"))
      .mockResolvedValueOnce(groqReply('[{"name":'))
      .mockResolvedValueOnce(groqReply("Too short."))
      .mockResolvedValueOnce(new Response("rate limited", { status: 429 }));

    const resume = await generateResumeContent(classification, role);

    expect(resume).toMatchObject({
      source: "fallback",
      projectDescriptions: [{ description: "An API project" }],
      skillSummary: fallbackSkillSummary,
      skills,
    });
    expect(resume.professionalSummary).toContain("Proficient in TypeScript.");
  });

  it.each([
    ["missing", undefined],
    ["non-string", 42],
    ["empty", ""],
    ["whitespace-only", " \n\t "],
    ["empty after cleaning", 'Here is a skill summary: "  "'],
  ])(
    "uses a fallback when the skill summary is %s",
    async (_label, summary) => {
      mockValidSections(JSON.stringify({ summary, skills }));

      expect(await generateResumeContent(classification, role)).toMatchObject({
        source: "fallback",
        professionalSummary,
        skillSummary: fallbackSkillSummary,
        skills,
      });
    }
  );

  it("falls back when structured sections have no usable entries", async () => {
    fetchMock
      .mockResolvedValueOnce(groqReply('[null, {"text":"   "}]'))
      .mockResolvedValueOnce(
        groqReply('[null, {"name":123}, {"name":"invented"}]')
      )
      .mockResolvedValueOnce(groqReply(professionalSummary))
      .mockResolvedValueOnce(
        groqReply(
          JSON.stringify({
            summary: skillSummary,
            skills: [null, { category: "Languages", skills: [42, "COBOL"] }],
          })
        )
      );

    expect(await generateResumeContent(classification, role)).toMatchObject({
      source: "fallback",
      professionalSummary,
      projectDescriptions: [{ description: "An API project" }],
      skillSummary: fallbackSkillSummary,
      skills,
    });
  });

  it.each([
    { state: "empty", topLanguages: [] },
    { state: "missing", topLanguages: undefined },
  ])(
    "omits the proficiency sentence when top languages are $state",
    async ({ topLanguages }) => {
      vi.stubEnv("GROQ_API_KEY", undefined);
      const analysis = JSON.parse(
        JSON.stringify({
          ...classification,
          contributionScores: {
            ...classification.contributionScores,
            topLanguages,
          },
        })
      );

      const resume = await generateResumeContent(analysis, role);

      expect(fetchMock).not.toHaveBeenCalled();
      expect(resume.source).toBe("fallback");
      expect(resume.professionalSummary).toMatch(/across 1 repository\.$/);
      expect(resume.bulletPoints.at(-1)?.technologies).toEqual([]);
    }
  );
});
