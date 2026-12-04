import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import PersonalityReport from "../../src/components/personality/PersonalityReport";
import type { PersonalityReport as PersonalityReportData } from "../../src/lib/personality-analysis";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: null }),
}));
vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));
// The card (PNG export) and radar (chart) are not under test here.
vi.mock("../../src/components/PersonalityCard", () => ({
  default: () => <div data-testid="personality-card" />,
}));
vi.mock("../../src/components/PersonalityRadar", () => ({
  default: () => <div data-testid="personality-radar" />,
}));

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
  render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <PersonalityReport />
    </NextIntlClientProvider>
  );
  fireEvent.click(screen.getByRole("button", { name: /generate/i }));
  await screen.findByRole("button", { name: /regenerate report/i });
}

describe("PersonalityReport template notice", () => {
  beforeEach(() => {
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
