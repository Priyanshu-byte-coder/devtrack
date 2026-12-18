import React from "react";
import { afterEach, describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";
import PRMetrics, { WeeklyChart, formatDuration, type MetricStatusFilter } from "@/components/PRMetrics";
import { summarizePullRequests, type PullRequestSummary } from "@/lib/pull-requests";

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: "org::acme" }),
}));

afterEach(() => vi.unstubAllGlobals());

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>
  );
}

const sampleWeeks: PullRequestSummary["weeks"] = [
  { weekStart: "2026-11-01", opened: 5, merged: 3 },
  { weekStart: "2026-11-08", opened: 2, merged: 4 },
  { weekStart: "2026-11-15", opened: 7, merged: 6 },
];

describe("PRMetrics - WeeklyChart status filtering (#1488)", () => {
  it("renders both Opened and Merged legends when filter is 'all'", () => {
    renderWithIntl(<WeeklyChart weeks={sampleWeeks} filter="all" />);
    expect(screen.getByText("Opened")).toBeDefined();
    expect(screen.getByText("Merged")).toBeDefined();
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")).toContain("opened,");
    expect(chart.getAttribute("aria-label")).toContain("merged");
  });

  it("renders only Opened legend and series when filter is 'open'", () => {
    renderWithIntl(<WeeklyChart weeks={sampleWeeks} filter="open" />);
    expect(screen.getByText("Opened")).toBeDefined();
    expect(screen.queryByText("Merged")).toBeNull();
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")).toContain("opened");
    expect(chart.getAttribute("aria-label")).not.toContain("merged");
  });

  it("renders only Merged legend and series when filter is 'merged'", () => {
    renderWithIntl(<WeeklyChart weeks={sampleWeeks} filter="merged" />);
    expect(screen.queryByText("Opened")).toBeNull();
    expect(screen.getByText("Merged")).toBeDefined();
    const chart = screen.getByRole("img");
    expect(chart.getAttribute("aria-label")).toContain("merged");
    expect(chart.getAttribute("aria-label")).not.toContain("opened");
  });
});

describe("PRMetrics - formatDuration", () => {
  it("formats hours accurately", () => {
    expect(formatDuration(null)).toBe("—");
    expect(formatDuration(0.5)).toBe("<1h");
    expect(formatDuration(12)).toBe("12h");
    expect(formatDuration(48)).toBe("2d");
    expect(formatDuration(60)).toBe("2.5d");
  });
});

describe("PRMetrics - scoped review samples", () => {
  it("distinguishes an empty sample from no reviews", async () => {
    const summary = summarizePullRequests([], "30d");
    summary.reviews.totalSampled = true;
    summary.reviews.sampled = true;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ summary })));

    renderWithIntl(<PRMetrics />);

    expect(await screen.findByText("No matching reviews in the available sample."))
      .toBeDefined();
    expect(screen.queryByText(messages.pullRequests.reviews.empty)).toBeNull();
  });
  it("adds a lower-bound marker to a nonempty scoped count", async () => {
    const summary = summarizePullRequests([], "30d");
    summary.reviews.total = 1;
    summary.reviews.totalSampled = true;
    summary.reviews.sampled = true;
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ summary })));

    renderWithIntl(<PRMetrics />);

    expect(await screen.findByText("1+")).toBeDefined();
  });
});
