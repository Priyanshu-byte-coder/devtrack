import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it } from "vitest";
import RepoHealthGauge, {
  gaugeFillPath,
} from "@/components/repo-health/RepoHealthGauge";
import RepoHealthInsights from "@/components/repo-health/RepoHealthInsights";
import { generateInsights } from "@/lib/repo-health-insights";
import type { RepoHealthSignals } from "@/types/repo-health";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

afterEach(cleanup);

/** The end point and sweep flag of an SVG arc path. */
function arcOf(path: string) {
  const m = path.match(/A [\d.]+ [\d.]+ 0 (\d) (\d) ([\d.]+) ([\d.]+)$/);
  if (!m) throw new Error(`not an arc: ${path}`);
  return { largeArc: m[1], sweep: m[2], x: Number(m[3]), y: Number(m[4]) };
}

describe("RepoHealthGauge", () => {
  it("draws the arc over the top of the circle, not under it", () => {
    // Centre y is 92: an arc over the top has its points above it.
    const half = arcOf(gaugeFillPath(50)!);
    expect(half.sweep).toBe("1");
    expect(half.y).toBeLessThan(92);
    expect(half.x).toBeCloseTo(100, 0);

    const quarter = arcOf(gaugeFillPath(25)!);
    expect(quarter.x).toBeLessThan(100);
    expect(quarter.y).toBeLessThan(92);
  });

  it("draws no fill for 0 and the whole arc for 100", () => {
    expect(gaugeFillPath(0)).toBeNull();
    const full = arcOf(gaugeFillPath(100)!);
    expect(full).toMatchObject({ sweep: "1", largeArc: "0", x: 172, y: 92 });
    expect(gaugeFillPath(140)).toBe(gaugeFillPath(100));
  });

  it("keeps the score labels inside the view box", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <RepoHealthGauge score={72} grade="green" />
      </NextIntlClientProvider>
    );
    const [, minY, , height] = container
      .querySelector("svg")!
      .getAttribute("viewBox")!
      .split(" ")
      .map(Number);
    for (const text of container.querySelectorAll("text")) {
      const y = Number(text.getAttribute("y"));
      expect(y).toBeGreaterThan(minY);
      expect(y).toBeLessThan(minY + height);
    }
    expect(screen.getByRole("img")).toHaveAccessibleName(
      "Repository health score: 72 out of 100"
    );
  });
});

const signals = (over: Partial<RepoHealthSignals>): RepoHealthSignals => ({
  commitFrequency: 12,
  prMergeRate: null,
  avgPrOpenTimeHours: null,
  openIssuesCount: 0,
  daysSinceLastCommit: 1,
  contributorCount: null,
  documentationScore: null,
  ...over,
});

function renderInsights(s: RepoHealthSignals, locale = "en", messages = en) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <RepoHealthInsights insights={generateInsights(s)} />
    </NextIntlClientProvider>
  );
}

describe("RepoHealthInsights", () => {
  it("uses real plurals instead of day(s)", () => {
    renderInsights(signals({ daysSinceLastCommit: 1 }));
    expect(
      screen.getByText("Last commit was 1 day ago — excellent recency signal.")
    ).toBeInTheDocument();
    cleanup();

    renderInsights(signals({ daysSinceLastCommit: 3 }));
    expect(
      screen.getByText("Last commit was 3 days ago — excellent recency signal.")
    ).toBeInTheDocument();
  });

  it("pluralises a single commit", () => {
    renderInsights(signals({ commitFrequency: 1 }));
    expect(
      screen.getByText(/^Only 1 commit in the analysis window/)
    ).toBeInTheDocument();
  });

  it("formats and pluralises in Spanish", () => {
    renderInsights(
      signals({ avgPrOpenTimeHours: 24 * 9, prMergeRate: 1 }),
      "es",
      es
    );
    expect(screen.getByText(/es de 9 días\./)).toBeInTheDocument();
  });
});
