import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, expect, it } from "vitest";
import messages from "../../messages/en.json";
import ContributionStats from "../../src/components/career-intelligence/ContributionStats";
import type { ContributionScores } from "../../src/types/cv-types";

const scores = {
  totalPRsMerged: 1,
  totalReposContributed: 2,
  topLanguages: [],
  totalAdditions: 3,
  totalDeletions: 4,
  totalReviews: 5,
} as unknown as ContributionScores;

const stats = messages.careerIntelligence.stats;

describe("ContributionStats", () => {
  it("shows every number in a colour of its own", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ContributionStats scores={scores} />
      </NextIntlClientProvider>
    );

    const colors = [
      [stats.prsMerged, "1"],
      [stats.repositories, "2"],
      [stats.languages, "0"],
      [stats.linesAdded, "3"],
      [stats.linesRemoved, "4"],
      [stats.reviews, "5"],
    ].map(([name, count]) => {
      const value = screen.getByText(name).parentElement!.querySelector("b")!;
      expect(value).toHaveTextContent(count);
      return value.getAttribute("style");
    });

    expect(new Set(colors).size).toBe(6);
  });
});
