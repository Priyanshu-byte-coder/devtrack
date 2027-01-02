import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import type {
  ContributionClassification,
  CVGenerateRequest,
  ResumeContent,
} from "@/types/cv-types";

const toastMocks = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: toastMocks,
}));

import CareerIntelligence from "@/components/career-intelligence/CareerIntelligence";

function renderPage() {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <CareerIntelligence />
    </NextIntlClientProvider>
  );
}

function jsonResponse(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  );
}

function makeAnalysis(
  generatedAt: string,
  totalPRsMerged: number,
  repoName = "devtrack"
): ContributionClassification {
  return {
    techStack: {
      languages: [
        {
          name: "TypeScript",
          confidence: "high",
          source: "language",
          occurrences: 5,
        },
      ],
      frameworks: [],
      tools: [],
    },
    domains: [
      {
        domain: "Frontend",
        score: 88,
        evidence: [`Merged ${totalPRsMerged} PRs in ${repoName}`],
      },
    ],
    primaryDomain: "Frontend",
    repositoryAnalyses: [
      {
        name: repoName,
        nameWithOwner: `owner/${repoName}`,
        url: `https://github.com/owner/${repoName}`,
        description: "Developer analytics dashboard",
        detectedDomains: ["Frontend"],
        languages: ["TypeScript"],
        topics: ["react"],
        complexity: "high",
        prsMerged: totalPRsMerged,
        totalAdditions: 500,
        totalDeletions: 120,
        relevanceByRole: {
          "Frontend Developer": 92,
          "Backend Developer": 75,
        },
      },
    ],
    contributionScores: {
      totalPRsMerged,
      totalCommits: 24,
      totalAdditions: 500,
      totalDeletions: 120,
      totalReposContributed: 1,
      totalIssues: 3,
      totalReviews: 4,
      avgPRSize: 100,
      topLanguages: ["TypeScript"],
    },
    generatedAt,
  };
}

function makeResume(
  role: string,
  summary: string,
  generatedAt: string
): ResumeContent {
  return {
    role,
    profile: {
      name: "Naman Example",
      login: "naman",
      email: "naman@example.com",
      location: "Remote",
      website: null,
    },
    professionalSummary: summary,
    bulletPoints: [
      {
        text: `Built ${role} features with full test coverage.`,
        repository: "devtrack",
        confidence: 90,
        technologies: ["TypeScript", "React"],
      },
    ],
    projectDescriptions: [
      {
        name: "devtrack",
        nameWithOwner: "owner/devtrack",
        url: "https://github.com/owner/devtrack",
        description: "Open-source developer analytics app.",
        highlights: ["Merged pull requests"],
        technologies: ["TypeScript", "React"],
      },
    ],
    skillSummary: "TypeScript, React, Next.js",
    skills: [
      { category: "Languages", skills: ["TypeScript", "React", "Next.js"] },
    ],
    generatedAt,
  };
}

describe("CareerIntelligence", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("loads without ?refresh=true on initial scan after empty cache restore", async () => {
    const firstScan = makeAnalysis("2026-12-04T10:00:00.000Z", 12, "alpha-app");
    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (
        url === "/api/cv/analyze" &&
        (!init?.method || init.method === "GET")
      ) {
        return jsonResponse(200, { analysis: null });
      }
      if (url === "/api/cv/analyze" && init?.method === "POST") {
        return jsonResponse(200, { analysis: firstScan, cached: false });
      }
      throw new Error(`Unexpected fetch: ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();

    const analyzeBtn = await screen.findByRole("button", {
      name: "Analyze GitHub activity",
    });
    fireEvent.click(analyzeBtn);

    await screen.findByText("alpha-app");
    expect(
      screen.getByRole("button", { name: "Re-scan GitHub" })
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith("/api/cv/analyze", {
      method: "POST",
    });
  });

  it("forces cache bypass on Re-scan GitHub, clears stale drafts, and sends the updated analysis when regenerating", async () => {
    const analysisV1 = makeAnalysis("2026-12-04T10:00:00.000Z", 11, "old-repo");
    const analysisV2 = makeAnalysis(
      "2026-12-04T12:00:00.000Z",
      27,
      "fresh-repo"
    );
    const resumeV1 = makeResume(
      "Frontend Developer",
      "Stale v1 summary before re-scan.",
      "2026-12-04T10:05:00.000Z"
    );
    const resumeV2 = makeResume(
      "Frontend Developer",
      "Fresh v2 summary after re-scan.",
      "2026-12-04T12:05:00.000Z"
    );

    let generateCalls = 0;
    const generateBodies: Array<Record<string, unknown>> = [];

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (
        url === "/api/cv/analyze" &&
        (!init?.method || init.method === "GET")
      ) {
        return jsonResponse(200, { analysis: analysisV1, cached: true });
      }
      if (url === "/api/cv/analyze?refresh=true" && init?.method === "POST") {
        return jsonResponse(200, { analysis: analysisV2, cached: false });
      }
      if (url === "/api/cv/generate" && init?.method === "POST") {
        generateCalls += 1;
        generateBodies.push(JSON.parse(String(init.body)));
        return jsonResponse(200, {
          content: generateCalls === 1 ? resumeV1 : resumeV2,
          cached: false,
        });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();

    await screen.findByText("old-repo");
    fireEvent.click(
      screen.getByRole("button", { name: /Frontend Developer/i })
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));

    await screen.findByText(/Stale v1 summary before re-scan\./);

    fireEvent.click(screen.getByRole("button", { name: "Re-scan GitHub" }));

    await screen.findByText("fresh-repo");
    expect(
      screen.queryByText(/Stale v1 summary before re-scan\./)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Download PDF" })
    ).not.toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith("/api/cv/analyze?refresh=true", {
      method: "POST",
      cache: "no-store",
    });

    fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));
    await screen.findByText(/Fresh v2 summary after re-scan\./);

    expect(generateBodies[1]?.analysis).toEqual(analysisV2);
  });

  it("explains resume lines from the analysis on the page", async () => {
    const analysis = makeAnalysis("2026-12-04T10:00:00.000Z", 12);
    const fetchMock = vi.fn((input: RequestInfo | URL) =>
      String(input) === "/api/cv/generate"
        ? jsonResponse(200, {
            content: makeResume("Frontend Developer", "Summary.", ""),
            cached: false,
          })
        : jsonResponse(200, { analysis, cached: true })
    );
    vi.stubGlobal("fetch", fetchMock);

    renderPage();
    fireEvent.click(
      await screen.findByRole("button", { name: /Frontend Developer/i })
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));
    const tab = await screen.findByRole("tab", {
      name: "Experience Bullet Points",
    });
    fireEvent.mouseDown(tab);
    fireEvent.click(tab);
    const requests = fetchMock.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: "Why this line?" }));

    expect(
      screen.getByText("12 merged pull requests, 500 lines added, 120 removed")
    ).toBeInTheDocument();
    // Everything in the panel is already on the page.
    expect(fetchMock).toHaveBeenCalledTimes(requests);
  });

  it("preserves previously loaded analysis and generated resume when Re-scan GitHub fails", async () => {
    const analysisV1 = makeAnalysis(
      "2026-12-04T10:00:00.000Z",
      15,
      "stable-repo"
    );
    const resumeV1 = makeResume(
      "Frontend Developer",
      "Existing draft that should survive failed rescan.",
      "2026-12-04T10:10:00.000Z"
    );

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (
        url === "/api/cv/analyze" &&
        (!init?.method || init.method === "GET")
      ) {
        return jsonResponse(200, { analysis: analysisV1, cached: true });
      }
      if (url === "/api/cv/generate" && init?.method === "POST") {
        return jsonResponse(200, { content: resumeV1, cached: true });
      }
      if (url === "/api/cv/analyze?refresh=true" && init?.method === "POST") {
        return jsonResponse(429, { error: "Try again later" });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();

    await screen.findByText("stable-repo");
    fireEvent.click(
      screen.getByRole("button", { name: /Frontend Developer/i })
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));

    await screen.findByText(
      /Existing draft that should survive failed rescan\./
    );

    fireEvent.click(screen.getByRole("button", { name: "Re-scan GitHub" }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeInTheDocument();
    });

    expect(toastMocks.error).toHaveBeenCalled();
    expect(screen.getByText("stable-repo")).toBeInTheDocument();
    expect(
      screen.getByText(/Existing draft that should survive failed rescan\./)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Re-scan GitHub" })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Analyze GitHub activity" })
    ).not.toBeInTheDocument();
  });

  it("shows the localized session-expired message when analysis returns 401 token_expired", async () => {
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (
        url === "/api/cv/analyze" &&
        (!init?.method || init.method === "GET")
      ) {
        return jsonResponse(404, { error: "No analysis yet" });
      }
      if (url === "/api/cv/analyze" && init?.method === "POST") {
        return jsonResponse(401, { error: "token_expired" });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url}`);
    });

    renderPage();

    const analyzeBtn = await screen.findByRole("button", {
      name: "Analyze GitHub activity",
    });
    fireEvent.click(analyzeBtn);

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Your session expired. Sign in again.");
    expect(alert).not.toHaveTextContent("token_expired");
    expect(toastMocks.error).toHaveBeenCalledWith(
      "Your session expired. Sign in again."
    );
  });

  it("hides mismatched previews when switching roles and restores edited drafts per role", async () => {
    const analysis = makeAnalysis(
      "2026-12-04T10:00:00.000Z",
      20,
      "multi-role-repo"
    );
    const frontendResume = makeResume(
      "Frontend Developer",
      "Initial Frontend summary.",
      "2026-12-04T10:05:00.000Z"
    );
    const backendResume = makeResume(
      "Backend Developer",
      "Initial Backend summary.",
      "2026-12-04T10:06:00.000Z"
    );

    const fetchMock = vi.fn((input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === "string" ? input : input.toString();
      if (
        url === "/api/cv/analyze" &&
        (!init?.method || init.method === "GET")
      ) {
        return jsonResponse(200, { analysis, cached: true });
      }
      if (url === "/api/cv/generate" && init?.method === "POST") {
        const body = JSON.parse(String(init.body)) as { role: string };
        return jsonResponse(200, {
          content:
            body.role === "Frontend Developer" ? frontendResume : backendResume,
          cached: false,
        });
      }
      throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderPage();

    await screen.findByText("multi-role-repo");

    // Generate Frontend Developer resume and edit its summary
    fireEvent.click(
      screen.getByRole("button", { name: /Frontend Developer/i })
    );
    fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));
    await screen.findByText(/Initial Frontend summary\./);

    fireEvent.click(screen.getByRole("button", { name: "Edit Content" }));
    const summaryInput = screen.getByLabelText("Professional Summary");
    fireEvent.change(summaryInput, {
      target: { value: "Customized Frontend summary." },
    });

    // Switch to Backend Developer: Frontend preview must disappear immediately
    fireEvent.click(screen.getByRole("button", { name: /Backend Developer/i }));
    expect(
      screen.queryByText(/Customized Frontend summary\./)
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Download PDF" })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Generate resume" })
    ).toBeInTheDocument();

    // Generate Backend Developer resume
    fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));
    await screen.findByText(/Initial Backend summary\./);

    const generateCallsBeforeSwitchBack = fetchMock.mock.calls.filter(
      ([url]) => url === "/api/cv/generate"
    ).length;
    expect(generateCallsBeforeSwitchBack).toBe(2);

    // Switch back to Frontend Developer: edited draft restores without re-fetching
    fireEvent.click(
      screen.getByRole("button", { name: /Frontend Developer/i })
    );
    expect(
      screen.queryByText(/Initial Backend summary\./)
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(/Customized Frontend summary\./)
    ).toBeInTheDocument();

    const generateCallsAfterSwitchBack = fetchMock.mock.calls.filter(
      ([url]) => url === "/api/cv/generate"
    ).length;
    expect(generateCallsAfterSwitchBack).toBe(2);
  });

  describe("edited drafts", () => {
    const analysisV1 = makeAnalysis("2026-12-04T10:00:00.000Z", 11, "old-repo");
    const analysisV2 = makeAnalysis(
      "2026-12-04T12:00:00.000Z",
      27,
      "fresh-repo"
    );
    const originalResume = makeResume(
      "Frontend Developer",
      "Original cached summary.",
      "2026-12-04T10:05:00.000Z"
    );
    const editedSummary = "My hand-edited summary.";
    const generate = vi.fn<(body: CVGenerateRequest) => Promise<Response>>(() =>
      jsonResponse(200, { content: originalResume, cached: true })
    );

    beforeEach(async () => {
      vi.stubGlobal("fetch", (url: string, init?: RequestInit) => {
        if (url === "/api/cv/analyze" && !init?.method) {
          return jsonResponse(200, { analysis: analysisV1, cached: true });
        }
        if (url === "/api/cv/analyze?refresh=true" && init?.method === "POST") {
          return jsonResponse(200, { analysis: analysisV2, cached: false });
        }
        if (url === "/api/cv/generate" && init?.method === "POST") {
          return generate(JSON.parse(String(init.body)) as CVGenerateRequest);
        }
        throw new Error(`Unexpected fetch: ${init?.method ?? "GET"} ${url}`);
      });

      renderPage();
      await screen.findByText("old-repo");
      fireEvent.click(
        screen.getByRole("button", { name: /Frontend Developer/i })
      );
      fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));
      await screen.findByText(originalResume.professionalSummary, {
        exact: false,
      });

      fireEvent.click(screen.getByRole("button", { name: "Edit Content" }));
      fireEvent.change(screen.getByLabelText("Professional Summary"), {
        target: { value: editedSummary },
      });
      fireEvent.click(screen.getByRole("button", { name: "Preview Mode" }));
      expect(
        screen.getByText(editedSummary, { exact: false })
      ).toBeInTheDocument();
    });

    it("keeps an edited draft after a successful re-scan and when switching roles", async () => {
      const backendResume = makeResume(
        "Backend Developer",
        "Unedited Backend summary.",
        "2026-12-04T10:06:00.000Z"
      );
      generate.mockImplementationOnce(() =>
        jsonResponse(200, { content: backendResume, cached: false })
      );
      fireEvent.click(
        screen.getByRole("button", { name: /Backend Developer/i })
      );
      fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));
      await screen.findByText(backendResume.professionalSummary, {
        exact: false,
      });
      fireEvent.click(
        screen.getByRole("button", { name: /Frontend Developer/i })
      );

      fireEvent.click(screen.getByRole("button", { name: "Re-scan GitHub" }));
      await screen.findByText("fresh-repo");

      expect(
        screen.getByText(editedSummary, { exact: false })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Download PDF" })
      ).toBeInTheDocument();

      fireEvent.click(
        screen.getByRole("button", { name: /Backend Developer/i })
      );
      expect(
        screen.queryByText(backendResume.professionalSummary, { exact: false })
      ).not.toBeInTheDocument();
      expect(
        screen.queryByText(editedSummary, { exact: false })
      ).not.toBeInTheDocument();

      fireEvent.click(
        screen.getByRole("button", { name: /Frontend Developer/i })
      );
      expect(
        screen.getByText(editedSummary, { exact: false })
      ).toBeInTheDocument();
      expect(generate).toHaveBeenCalledTimes(2);
    });

    it("keeps an edited draft for a role that is inactive during re-scan", async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Backend Developer/i })
      );
      fireEvent.click(screen.getByRole("button", { name: "Re-scan GitHub" }));
      await screen.findByText("fresh-repo");

      expect(
        screen.queryByText(editedSummary, { exact: false })
      ).not.toBeInTheDocument();
      fireEvent.click(
        screen.getByRole("button", { name: /Frontend Developer/i })
      );
      expect(
        screen.getByText(editedSummary, { exact: false })
      ).toBeInTheDocument();
      expect(generate).toHaveBeenCalledTimes(1);
    });

    it.each(["Generate resume", "Regenerate"])(
      "asks before %s can replace an edited draft and preserves it on cancel",
      async (action) => {
        fireEvent.click(screen.getByRole("button", { name: action }));

        await screen.findByRole("button", { name: "Generate resume" });
        expect(
          screen.queryByText(originalResume.professionalSummary, {
            exact: false,
          })
        ).not.toBeInTheDocument();
        expect(
          screen.getByText(editedSummary, { exact: false })
        ).toBeInTheDocument();
        const dialog = within(screen.getByRole("dialog"));
        expect(dialog.getByText("Replace edited draft?")).toBeInTheDocument();
        expect(generate).toHaveBeenCalledTimes(1);

        fireEvent.click(dialog.getByRole("button", { name: "Cancel" }));

        expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
        expect(
          screen.getByText(editedSummary, { exact: false })
        ).toBeInTheDocument();
        expect(generate).toHaveBeenCalledTimes(1);
      }
    );

    it("replaces the draft after confirmation using the refreshed analysis", async () => {
      const freshResume = makeResume(
        "Frontend Developer",
        "Summary based on the refreshed analysis.",
        "2026-12-04T12:05:00.000Z"
      );
      generate.mockImplementationOnce(() =>
        jsonResponse(200, { content: freshResume, cached: false })
      );

      fireEvent.click(screen.getByRole("button", { name: "Re-scan GitHub" }));
      await screen.findByText("fresh-repo");
      fireEvent.click(screen.getByRole("button", { name: "Generate resume" }));

      const dialog = within(screen.getByRole("dialog"));
      expect(generate).toHaveBeenCalledTimes(1);
      fireEvent.click(dialog.getByRole("button", { name: "Replace draft" }));

      await screen.findByText(freshResume.professionalSummary, {
        exact: false,
      });
      expect(
        screen.queryByText(editedSummary, { exact: false })
      ).not.toBeInTheDocument();
      expect(generate).toHaveBeenCalledTimes(2);
      expect(generate).toHaveBeenLastCalledWith({
        role: "Frontend Developer",
        regenerate: false,
        analysis: analysisV2,
      });
    });

    it("keeps the edited draft when a confirmed regeneration fails", async () => {
      generate.mockImplementationOnce(() =>
        jsonResponse(429, { error: "Try again later" })
      );

      fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
      const dialog = within(screen.getByRole("dialog"));
      fireEvent.click(dialog.getByRole("button", { name: "Replace draft" }));

      expect(await screen.findByRole("alert")).toHaveTextContent(
        "Try again later"
      );
      expect(
        screen.getByText(editedSummary, { exact: false })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Download PDF" })
      ).toBeInTheDocument();
      expect(generate).toHaveBeenCalledTimes(2);
      expect(generate).toHaveBeenLastCalledWith({
        role: "Frontend Developer",
        regenerate: true,
        analysis: analysisV1,
      });

      fireEvent.click(screen.getByRole("button", { name: "Regenerate" }));
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(generate).toHaveBeenCalledTimes(2);
    });
  });
});
