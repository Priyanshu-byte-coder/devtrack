import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import PersonalityReport from "@/components/personality/PersonalityReport";
import type { PersonalityReport as PersonalityReportData } from "@/lib/personality-analysis";

const mocks = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: mocks.toastSuccess,
    error: mocks.toastError,
  },
}));

// jsdom has no WebGL.
vi.mock("@/components/dashboard/mind/MindStage", () => ({
  default: () => null,
}));

// The radar (chart) is not under test here.
vi.mock("@/components/PersonalityRadar", () => ({
  default: ({ report }: { report: PersonalityReportData }) => (
    <div data-testid="personality-radar">{report.archetype}</div>
  ),
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      {ui}
    </NextIntlClientProvider>
  );
}

const initialReport: PersonalityReportData = {
  workingStyle: "Night Owl",
  commitPattern: "Sprinter",
  collaborationStyle: "Open Source Hero",
  perfectionismScore: 72,
  nightCommitPct: 64,
  morningCommitPct: 8,
  archetype: "The Midnight Architect",
  tagline: "Night owl energy meets sprinter habits.",
  description: "You ship bold features late into the night.",
  strengths: ["Fast under pressure", "Strong collaborator", "Deep focus"],
  funFact: "42 merged PRs and counting.",
  source: "ai",
};

const refreshedReport: PersonalityReportData = {
  ...initialReport,
  archetype: "The Nocturnal Craftsman",
};

const NOTICE = "This report was written from a template, not by AI.";

function report(
  source: PersonalityReportData["source"]
): PersonalityReportData {
  return {
    workingStyle: "Night Owl",
    commitPattern: "Sprinter",
    collaborationStyle: "Team Player",
    perfectionismScore: 50,
    nightCommitPct: 40,
    morningCommitPct: 10,
    archetype: "The Midnight Architect",
    tagline: "Night Owl energy meets sprinter habits.",
    description: "A description.",
    strengths: ["Fast under pressure"],
    funFact: "A fun fact.",
    source,
  };
}

async function generate(source: PersonalityReportData["source"]) {
  vi.mocked(fetch).mockResolvedValue(
    Response.json({ data: report(source), cached: false })
  );
  renderWithIntl(<PersonalityReport />);
  fireEvent.click(screen.getByRole("button", { name: /generate/i }));
  await screen.findByRole("button", { name: /regenerate report/i });
}

describe("PersonalityReport template notice", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows the notice when the report came from the template", async () => {
    await generate("fallback");
    expect(screen.getByText(NOTICE)).toBeInTheDocument();
  });

  it("hides the notice when the report was written by AI", async () => {
    await generate("ai");
    expect(screen.queryByText(NOTICE)).not.toBeInTheDocument();
  });
});

describe("PersonalityReport", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("generates and renders the personality report and radar chart", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ data: initialReport, cached: false }),
    } as Response);
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(<PersonalityReport />);

    const generateButton = screen.getByRole("button", {
      name: /Generate My Personality Report/i,
    });
    expect(generateButton).toHaveClass("nd-btn");
    fireEvent.click(generateButton);

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "The Midnight Architect" })
      ).toBeInTheDocument();
      expect(screen.getByTestId("personality-radar")).toBeInTheDocument();
    });

    expect(
      screen.getByRole("button", { name: /Regenerate report/i })
    ).toHaveClass("nd-btn", "nd-btn-alt");
    // The scores behind the columns are on the page as text too.
    expect(screen.getByText("72")).toBeInTheDocument();
    // The component sends the browser time zone so commit hours are
    // bucketed on the developer's clock.
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/personality?timezone=${encodeURIComponent(
        Intl.DateTimeFormat().resolvedOptions().timeZone
      )}`
    );
    expect(mocks.toastSuccess).toHaveBeenCalledWith(
      "Your code personality report is ready!"
    );
  });

  it("preserves the loaded report when Regenerate hits a 429 rate limit", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: initialReport, cached: false }),
      } as Response)
      .mockResolvedValueOnce({
        ok: false,
        status: 429,
        headers: new Headers({ "Retry-After": "1800" }),
        json: async () => ({ error: "Rate limit exceeded" }),
      } as Response);
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(<PersonalityReport />);

    fireEvent.click(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "The Midnight Architect" })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Regenerate report/i }));

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Rate limit reached. Try again in 30 min."
      );
    });

    // Loaded report and radar chart remain visible instead of resetting to idle.
    expect(
      screen.getByRole("heading", { name: "The Midnight Architect" })
    ).toBeInTheDocument();
    expect(screen.getByTestId("personality-radar")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Generate My Personality Report/i })
    ).not.toBeInTheDocument();
    expect(mocks.toastError).toHaveBeenCalledWith(
      "Rate limit reached. Try again in 30 min."
    );
    expect(fetchMock).toHaveBeenLastCalledWith(
      `/api/personality?timezone=${encodeURIComponent(
        Intl.DateTimeFormat().resolvedOptions().timeZone
      )}&refresh=true`
    );
  });

  it("updates the report when Regenerate succeeds", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: initialReport, cached: false }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: refreshedReport, cached: false }),
      } as Response);
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(<PersonalityReport />);

    fireEvent.click(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "The Midnight Architect" })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Regenerate report/i }));

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "The Nocturnal Craftsman" })
      ).toBeInTheDocument();
    });
  });

  it("stays in idle state and shows an error when the initial generation fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        headers: new Headers(),
        json: async () => ({ error: "Metrics unavailable" }),
      } as Response)
    );

    renderWithIntl(<PersonalityReport />);

    fireEvent.click(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    );

    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Metrics unavailable"
      );
    });

    expect(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    ).toBeInTheDocument();
  });

  it("asks to sign in again when the session has expired", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          Response.json({ error: "Unauthorized" }, { status: 401 })
        )
    );
    renderWithIntl(<PersonalityReport />);
    fireEvent.click(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    );

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(
      "You're signed out. Sign in and try again."
    );
    expect(alert).not.toHaveTextContent("Unauthorized");
  });

  it("shows the not-enough-activity state instead of a report", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({
          data: null,
          insufficientActivity: true,
          minimum: { commits: 10, activeDays: 3 },
          cached: false,
        }),
      } as Response)
    );

    renderWithIntl(<PersonalityReport />);

    fireEvent.click(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    );

    await waitFor(() => {
      expect(screen.getByText("Not enough activity yet")).toBeInTheDocument();
    });

    expect(
      screen.getByText(/at least 10 commits spread over 3 different days/)
    ).toBeInTheDocument();
    expect(screen.queryByTestId("personality-radar")).not.toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(mocks.toastSuccess).not.toHaveBeenCalled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("replaces a loaded report with the empty state when Regenerate finds too little activity", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ data: initialReport, cached: false }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({
          data: null,
          insufficientActivity: true,
          minimum: { commits: 10, activeDays: 3 },
          cached: false,
        }),
      } as Response);
    vi.stubGlobal("fetch", fetchMock);

    renderWithIntl(<PersonalityReport />);

    fireEvent.click(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    );

    await waitFor(() => {
      expect(screen.getByTestId("personality-radar")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Regenerate report/i }));

    await waitFor(() => {
      expect(screen.getByText("Not enough activity yet")).toBeInTheDocument();
    });
    expect(screen.queryByTestId("personality-radar")).not.toBeInTheDocument();
  });
});
