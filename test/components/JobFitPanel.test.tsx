import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import hi from "../../messages/hi.json";
import ptBR from "../../messages/pt-BR.json";
import JobFitPanel from "@/components/career-intelligence/JobFitPanel";
import type { ContributionClassification } from "@/types/cv-types";
import type { JobMatchResult } from "@/types/cv-job-match";

const SAMPLE_ANALYSIS: ContributionClassification = {
  techStack: {
    languages: [
      {
        name: "TypeScript",
        confidence: "high",
        source: "language",
        occurrences: 3,
      },
    ],
    frameworks: [
      { name: "React", confidence: "high", source: "topic", occurrences: 2 },
    ],
    tools: [],
  },
  domains: [
    { domain: "FullStack", score: 80, evidence: ["TypeScript", "React"] },
  ],
  primaryDomain: "FullStack",
  repositoryAnalyses: [
    {
      name: "devtrack",
      nameWithOwner: "ada/devtrack",
      url: "https://github.com/ada/devtrack",
      description: "Developer analytics dashboard",
      detectedDomains: ["FullStack"],
      languages: ["TypeScript"],
      topics: ["react"],
      complexity: "high",
      prsMerged: 8,
      totalAdditions: 2500,
      totalDeletions: 400,
      relevanceByRole: {},
    },
  ],
  contributionScores: {
    totalPRsMerged: 8,
    totalCommits: 50,
    totalAdditions: 2500,
    totalDeletions: 400,
    totalReposContributed: 3,
    totalIssues: 2,
    totalReviews: 5,
    avgPRSize: 362,
    topLanguages: ["TypeScript"],
  },
  generatedAt: "2026-12-05T10:00:00.000Z",
};

const MOCK_RESULT: JobMatchResult = {
  jobSpec: {
    roleTitle: "AI Engineering Intern",
    seniority: "intern",
    requirements: [
      {
        id: "req-1",
        label: "TypeScript",
        category: "language",
        priority: "must",
        keywords: ["typescript"],
      },
      {
        id: "req-2",
        label: "PostgreSQL",
        category: "tool",
        priority: "nice",
        keywords: ["postgresql"],
      },
    ],
    extractionSource: "ai",
  },
  summary: {
    fitScore: 80,
    fitBand: "strong",
    provenCount: 1,
    partialCount: 0,
    gapCount: 1,
    mustHaveProven: 1,
    mustHaveTotal: 1,
  },
  requirementMatches: [
    {
      requirement: {
        id: "req-1",
        label: "TypeScript",
        category: "language",
        priority: "must",
        keywords: ["typescript"],
      },
      status: "proven",
      confidence: 95,
      explanation: "Proven in 1 repository (devtrack) via TypeScript.",
      evidenceRepos: [
        {
          name: "devtrack",
          nameWithOwner: "ada/devtrack",
          url: "https://github.com/ada/devtrack",
          reason: "Language: TypeScript",
          prsMerged: 8,
          totalAdditions: 2500,
        },
      ],
      matchedTech: ["TypeScript"],
    },
    {
      requirement: {
        id: "req-2",
        label: "PostgreSQL",
        category: "tool",
        priority: "nice",
        keywords: ["postgresql"],
      },
      status: "gap",
      confidence: 0,
      explanation:
        "Not detected in your scanned repositories, languages, or PR history.",
      evidenceRepos: [],
      matchedTech: [],
    },
  ],
  rankedRepos: [],
  tailoredBullets: [
    {
      text: "Engineered TypeScript features in devtrack, shipping 8 merged pull requests and 2,500 added lines.",
      repository: "devtrack",
      repositoryUrl: "https://github.com/ada/devtrack",
      requirementIds: ["req-1"],
      technologies: ["TypeScript"],
      confidence: 95,
    },
  ],
  gapQuests: [
    {
      requirementId: "req-2",
      requirementLabel: "PostgreSQL",
      title: "Add verifiable PostgreSQL proof",
      action: "Ship a small SQL schema and migration test in devtrack.",
      suggestedRepo: "devtrack",
      effort: "weekend-build",
    },
  ],
  applicationPitch:
    "Applying for the AI Engineering Intern role with direct GitHub evidence in TypeScript.",
  verification: {
    source: "ai",
    verified: true,
    checkedBullets: 1,
    keptBullets: 1,
    rejectedBullets: 0,
    ungroundedNumbersBlocked: 0,
    inventedTechStripped: 0,
  },
  generatedAt: "2026-12-05T10:05:00.000Z",
};

function renderPanel(
  props: Partial<React.ComponentProps<typeof JobFitPanel>> = {}
) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <JobFitPanel
        analysis={SAMPLE_ANALYSIS}
        hasResume={false}
        onApplyToResume={vi.fn()}
        {...props}
      />
    </NextIntlClientProvider>
  );
}

describe("JobFitPanel", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("loads sample posting, renders fit HUD, filters requirements, and applies bullets to resume", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ result: MOCK_RESULT, cached: false }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      })
    );
    const onApplyToResume = vi.fn();

    renderPanel({ onApplyToResume });

    const submit = screen.getByRole("button", { name: "Analyze job fit" });
    expect(submit).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", { name: "Load sample posting" })
    );
    expect(submit).toBeEnabled();

    fireEvent.click(submit);

    await waitFor(() => {
      expect(screen.getByText("AI Engineering Intern")).toBeInTheDocument();
    });

    expect(fetchSpy).toHaveBeenCalledWith(
      "/api/cv/match-job",
      expect.objectContaining({ method: "POST" })
    );
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(
      screen.getByText("Grounded · 1 bullets verified against GitHub")
    ).toBeInTheDocument();

    // Filter to Gaps only
    fireEvent.click(screen.getByRole("tab", { name: "Gaps (1)" }));
    expect(
      screen.getByText(
        "Not detected in your scanned repositories, languages, or PR history."
      )
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Proven in 1 repository (devtrack) via TypeScript.")
    ).not.toBeInTheDocument();

    // Apply matched role & bullets to resume
    fireEvent.click(
      screen.getByRole("button", { name: /Use role & generate resume/i })
    );
    expect(onApplyToResume).toHaveBeenCalledWith(
      "AI Engineering Intern",
      [
        expect.objectContaining({
          repository: "devtrack",
          technologies: ["TypeScript"],
        }),
      ],
      true
    );
  });

  it("surfaces API errors cleanly via an alert", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Rate limit exceeded" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    );

    renderPanel();
    fireEvent.click(
      screen.getByRole("button", { name: "Load sample posting" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Analyze job fit" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Rate limit exceeded"
      );
    });
  });

  it("keeps full careerIntelligence.jobMatch key parity across all 4 locales", () => {
    const flatten = (obj: Record<string, unknown>, prefix = ""): string[] =>
      Object.entries(obj).flatMap(([k, v]) => {
        const next = prefix ? `${prefix}.${k}` : k;
        return v && typeof v === "object" && !Array.isArray(v)
          ? flatten(v as Record<string, unknown>, next)
          : [next];
      });

    const enKeys = flatten(en.careerIntelligence.jobMatch).sort();
    expect(flatten(es.careerIntelligence.jobMatch).sort()).toEqual(enKeys);
    expect(flatten(hi.careerIntelligence.jobMatch).sort()).toEqual(enKeys);
    expect(flatten(ptBR.careerIntelligence.jobMatch).sort()).toEqual(enKeys);
  });
});
