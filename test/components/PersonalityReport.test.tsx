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

    fireEvent.click(
      screen.getByRole("button", { name: /Generate My Personality Report/i })
    );

    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: "The Midnight Architect" })
      ).toBeInTheDocument();
      expect(screen.getByTestId("personality-radar")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith("/api/personality");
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
    expect(fetchMock).toHaveBeenLastCalledWith("/api/personality?refresh=true");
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
});
