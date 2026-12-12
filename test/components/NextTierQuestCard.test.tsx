import { describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import NextTierQuestCard from "@/components/gamification/NextTierQuestCard";
import type { TierPlan } from "@/lib/gamification/tier-plan";

function renderCard(props: Parameters<typeof NextTierQuestCard>[0]) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NextTierQuestCard {...props} />
    </NextIntlClientProvider>
  );
}

const plan: TierPlan = {
  tier: "silver",
  nextTier: "gold",
  pointsToGo: 37,
  progress: 0.815,
  steps: [
    { lever: "prs", amount: 3 },
    { lever: "days", amount: 1 },
    { lever: "repos", amount: 2 },
  ],
};

describe("NextTierQuestCard", () => {
  it("shows the points to the next tier and each way to get there", () => {
    renderCard({ tier: "silver", plan });

    expect(
      screen.getByRole("heading", { name: "37 pts to Gold" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("progressbar", { name: "Progress to Gold" })
    ).toHaveAttribute("aria-valuenow", "81");

    const steps = screen.getAllByRole("listitem");
    expect(steps.map((step) => step.textContent)).toEqual([
      "3merged pull requests",
      "1day in a row",
      "2new repositories",
    ]);
  });

  it("says when the next tier is out of reach this season", () => {
    renderCard({ tier: "silver", plan: { ...plan, steps: [] } });

    expect(
      screen.getByText(
        "Gold is out of reach this season. The board starts fresh on the 1st."
      )
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).not.toBeInTheDocument();
  });

  it("names each card after its own heading", () => {
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <NextTierQuestCard tier="silver" plan={plan} />
        <NextTierQuestCard tier="legend" plan={null} />
      </NextIntlClientProvider>
    );

    expect(
      screen.getAllByRole("region").map((region) => region.textContent)
    ).toHaveLength(2);
    expect(
      screen.getByRole("region", { name: "37 pts to Gold" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("region", { name: "You're Legend" })
    ).toBeInTheDocument();
  });

  it("congratulates a Legend instead of planning", () => {
    renderCard({ tier: "legend", plan: null });

    expect(
      screen.getByRole("heading", { name: "You're Legend" })
    ).toBeInTheDocument();
    expect(screen.getByText(/Keep your score above 900/)).toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });
});
