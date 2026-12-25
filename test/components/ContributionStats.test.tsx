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
  it("gives every tile its own theme chart colour for the icon and the hover frame", () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <ContributionStats scores={scores} domains={[]} />
      </NextIntlClientProvider>
    );

    const tokens = [
      stats.prsMerged,
      stats.repositories,
      stats.languages,
      stats.linesAdded,
      stats.linesRemoved,
      stats.reviews,
    ].map((name) => {
      const label = screen.getByText(name);
      const icon = label.querySelector("svg")!.getAttribute("class")!;
      const token = /text-\[var\((--chart-\d)\)\]/.exec(icon)?.[1];
      expect(label.parentElement).toHaveClass(`hover:[--px-c:var(${token})]`);
      return token;
    });

    expect(new Set(tokens).size).toBe(6);
  });
});
