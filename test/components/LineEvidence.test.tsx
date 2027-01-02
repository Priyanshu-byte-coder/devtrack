import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import hi from "../../messages/hi.json";
import ptBR from "../../messages/pt-BR.json";
import ResumePreview from "@/components/career-intelligence/ResumePreview";
import type {
  ContributionClassification,
  RepositoryAnalysis,
  ResumeContent,
} from "@/types/cv-types";

const dashboard: RepositoryAnalysis = {
  name: "dashboard",
  nameWithOwner: "acme/dashboard",
  url: "https://github.com/acme/dashboard",
  description: "Used by 300 developers, 20% faster",
  detectedDomains: [],
  languages: ["TypeScript"],
  topics: [],
  technologies: ["Next.js"],
  complexity: "medium",
  prsMerged: 12,
  totalAdditions: 1900,
  totalDeletions: 1234,
  relevanceByRole: {},
  contributionHighlights: ["Add loading states", "Fix chart legend"],
};

const site = (owner: string): RepositoryAnalysis => ({
  ...dashboard,
  name: "site",
  nameWithOwner: `${owner}/site`,
  prsMerged: 1,
  description: null,
  contributionHighlights: undefined,
});

const analysis: ContributionClassification = {
  techStack: { languages: [], frameworks: [], tools: [] },
  domains: [],
  primaryDomain: "Frontend",
  repositoryAnalyses: [dashboard, site("acme"), site("beta")],
  contributionScores: {
    totalPRsMerged: 14,
    totalCommits: 400,
    totalAdditions: 5700,
    totalDeletions: 3702,
    totalReposContributed: 3,
    totalIssues: 0,
    totalReviews: 6,
    avgPRSize: 671,
    topLanguages: [],
  },
  generatedAt: "2027-01-01T00:00:00.000Z",
};

const LOCALES = { en, es, hi, "pt-BR": ptBR };

function resume(text: string, repository = ""): ResumeContent {
  return {
    role: "Full Stack Developer",
    professionalSummary: "",
    bulletPoints: [{ text, repository, confidence: 85, technologies: [] }],
    projectDescriptions: [],
    skillSummary: "",
    skills: [],
    generatedAt: "2027-01-01T00:00:00.000Z",
  };
}

/** Opens the Experience tab, where the lines are. */
function renderLine(
  content: ResumeContent,
  data: ContributionClassification | null = analysis,
  locale: keyof typeof LOCALES = "en",
  onError?: (error: Error) => void
) {
  const ui = (current: ResumeContent) => (
    <NextIntlClientProvider
      locale={locale}
      messages={LOCALES[locale]}
      onError={onError}
    >
      <ResumePreview
        content={current}
        analysis={data}
        onContentChange={vi.fn()}
      />
    </NextIntlClientProvider>
  );
  const { rerender } = render(ui(content));
  const tab = screen.getAllByRole("tab")[1];
  fireEvent.mouseDown(tab);
  fireEvent.click(tab);
  return { update: (next: ResumeContent) => rerender(ui(next)) };
}

const toggle = () => screen.getByRole("button", { name: "Why this line?" });

/** The opened panel, found the way a screen reader finds it. */
function openPanel() {
  fireEvent.click(toggle());
  const panel = document.getElementById(
    toggle().getAttribute("aria-controls") ?? ""
  );
  if (!panel) throw new Error("The toggle doesn't point at a panel");
  return within(panel);
}

/** The text of each number's row. */
const rows = (panel: ReturnType<typeof openPanel>) =>
  within(panel.getAllByRole("list").find((l) => l.querySelector("strong"))!)
    .getAllByRole("listitem")
    .map((li) => li.textContent);

describe("Why this line?", () => {
  afterEach(cleanup);

  it("opens and closes", () => {
    renderLine(resume("Merged 12 pull requests.", "acme/dashboard"));
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Add loading states")).not.toBeInTheDocument();

    openPanel();
    expect(toggle()).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Add loading states")).toBeInTheDocument();

    fireEvent.click(toggle());
    expect(toggle()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Add loading states")).not.toBeInTheDocument();
  });

  it("isn't offered without an analysis", () => {
    renderLine(resume("Merged 12 pull requests.", "acme/dashboard"), null);
    expect(screen.getByText("Merged 12 pull requests.")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Why this line?" })
    ).not.toBeInTheDocument();
  });

  it("shows the repository with its work", () => {
    renderLine(resume("Merged 12 pull requests.", "dashboard"));
    const panel = openPanel();
    expect(panel.getByRole("link", { name: "acme/dashboard" })).toHaveAttribute(
      "href",
      "https://github.com/acme/dashboard"
    );
    expect(
      panel.getByText(
        "12 merged pull requests, 1,900 lines added, 1,234 removed"
      )
    ).toBeInTheDocument();
    expect(panel.getByText("Next.js")).toBeInTheDocument();
    expect(panel.getByText("Fix chart legend")).toBeInTheDocument();
  });

  it("calls partial line totals a minimum", () => {
    renderLine(resume("Improved docs.", "dashboard"), {
      ...analysis,
      repositoryAnalyses: [{ ...dashboard, partialLines: true }],
    });
    expect(
      openPanel().getByText(
        "12 merged pull requests, at least 1,900 lines added and 1,234 removed"
      )
    ).toBeInTheDocument();
  });

  it("never links to an unsafe address", () => {
    renderLine(resume("Improved docs.", "dashboard"), {
      ...analysis,
      repositoryAnalyses: [{ ...dashboard, url: "javascript:alert(1)" }],
    });
    const panel = openPanel();
    expect(panel.queryByRole("link")).not.toBeInTheDocument();
    expect(panel.getByText("acme/dashboard")).toBeInTheDocument();
  });

  it("says where each number comes from", () => {
    renderLine(
      resume(
        "Merged 10+ pull requests for 300 developers, made it 20% faster and cut costs by 40%.",
        "acme/dashboard"
      )
    );
    expect(rows(openPanel())).toEqual([
      "10+: 12 merged pull requests in acme/dashboard",
      "300: 300 in the description of acme/dashboard",
      "20%: 20% in the description of acme/dashboard",
      "40%: doesn't match the GitHub data for this line",
    ]);
  });

  it("shows both figures behind a diff", () => {
    renderLine(resume("Shipped +1900/-1234 lines.", "acme/dashboard"));
    expect(rows(openPanel())).toEqual([
      "1900/-1234: 1,900 lines added in acme/dashboard; 1,234 lines removed in acme/dashboard",
    ]);
  });

  it("uses the whole profile for a general line", () => {
    renderLine(resume("Authored 400 commits."));
    const panel = openPanel();
    expect(
      panel.getByText(/This line isn't about one repository/)
    ).toBeInTheDocument();
    expect(rows(panel)).toEqual(["400: 400 commits across your profile"]);
  });

  it.each([
    ["site", /More than one of your repositories is called “site”/],
    ["nope", /“nope” isn't in your GitHub analysis/],
  ])("explains why %s has no data", (repository, message) => {
    renderLine(resume("Improved docs.", repository));
    expect(openPanel().getByText(message)).toBeInTheDocument();
  });

  it("leaves out what an older analysis doesn't have", () => {
    renderLine(resume("Improved docs.", "acme/dashboard"), {
      ...analysis,
      repositoryAnalyses: [
        {
          ...dashboard,
          technologies: undefined,
          contributionHighlights: undefined,
        },
      ],
    });
    const panel = openPanel();
    expect(
      panel.getByText("There are no numbers to check in this line.")
    ).toBeInTheDocument();
    expect(panel.queryByRole("list")).not.toBeInTheDocument();
    expect(panel.queryByText(/Some of your work/)).not.toBeInTheDocument();
  });

  it("checks a number again as the line is edited", () => {
    const { update } = renderLine(
      resume("Merged 12 pull requests.", "acme/dashboard")
    );
    fireEvent.click(screen.getByRole("button", { name: /Edit Content/i }));
    expect(rows(openPanel())).toEqual([
      "12: 12 merged pull requests in acme/dashboard",
    ]);

    update(resume("Merged 99 pull requests.", "acme/dashboard"));
    expect(screen.getByText("99:").closest("li")).toHaveTextContent(
      "doesn't match the GitHub data for this line"
    );
  });

  it.each(["en", "es", "hi", "pt-BR"] as const)(
    "has every text in %s",
    (locale) => {
      const onError = vi.fn();
      const texts: [string, string][] = [
        [
          "Shipped +1900/-1234 lines, changed 3,134 lines, a net 666 lines, for 300 developers, 99 PRs.",
          "acme/dashboard",
        ],
        [
          "Merged 14 PRs, 400 commits, 6 reviews and an average of 671 lines in 3 repositories.",
          "",
        ],
        ["Improved docs.", "site"],
        ["Improved docs.", "nope"],
      ];
      for (const [text, repository] of texts) {
        for (const partialLines of [false, true]) {
          renderLine(
            resume(text, repository),
            {
              ...analysis,
              repositoryAnalyses: analysis.repositoryAnalyses.map((r) => ({
                ...r,
                partialLines,
              })),
            },
            locale,
            onError
          );
          const button = document.querySelector("button[aria-expanded]");
          fireEvent.click(button!);
          cleanup();
        }
      }
      expect(onError).not.toHaveBeenCalled();
      // A locale that lacks a text falls back to English without an error.
      const keys = (o: object): string[] =>
        Object.entries(o).flatMap(([k, v]) =>
          typeof v === "object" ? keys(v).map((x) => `${k}.${x}`) : [k]
        );
      expect(keys(LOCALES[locale].careerIntelligence.preview.evidence)).toEqual(
        keys(en.careerIntelligence.preview.evidence)
      );
    }
  );
});
