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
import PersonalityCard from "@/components/PersonalityCard";
import type { PersonalityReport } from "@/lib/personality-analysis";

const mocks = vi.hoisted(() => ({
  toPng: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("html-to-image", () => ({
  toPng: mocks.toPng,
}));

vi.mock("sonner", () => ({
  toast: {
    error: mocks.toastError,
  },
}));

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      {ui}
    </NextIntlClientProvider>
  );
}

const report: PersonalityReport = {
  workingStyle: "Early Bird",
  commitPattern: "Marathoner",
  collaborationStyle: "Team Player",
  perfectionismScore: 81,
  nightCommitPct: 5,
  morningCommitPct: 62,
  archetype: "The Sunrise Strategist",
  tagline: "Early bird energy meets marathoner habits.",
  description: "Steady morning commits across your repositories.",
  strengths: ["Reliable output", "Reliable output"],
  funFact: "18 merged PRs and counting.",
  source: "ai",
};

describe("PersonalityCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders archetype details, traits, and handles PNG download", async () => {
    mocks.toPng.mockResolvedValue("data:image/png;base64,abc");
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    renderWithIntl(<PersonalityCard report={report} username="ada" />);

    expect(
      screen.getByRole("heading", { name: "The Sunrise Strategist" })
    ).toHaveClass("font-pixel");
    expect(screen.getByText("devtrack.live/u/ada")).toBeInTheDocument();
    expect(screen.getAllByText("Reliable output")).toHaveLength(2);

    const downloadBtn = screen.getByRole("button", {
      name: "Download personality card as PNG",
    });
    expect(downloadBtn).toHaveClass("px-btn", "px-btn-ghost");
    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(mocks.toPng).toHaveBeenCalledTimes(1);
      expect(clickSpy).toHaveBeenCalledTimes(1);
    });
    expect(downloadBtn).not.toBeDisabled();
    expect(mocks.toastError).not.toHaveBeenCalled();
  });

  it("shows an error toast when PNG generation fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.toPng.mockRejectedValue(new Error("canvas tainted"));

    renderWithIntl(<PersonalityCard report={report} username="ada" />);

    const downloadBtn = screen.getByRole("button", {
      name: "Download personality card as PNG",
    });
    fireEvent.click(downloadBtn);

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        "Failed to download personality card image"
      );
    });
    expect(downloadBtn).not.toBeDisabled();
  });
});
