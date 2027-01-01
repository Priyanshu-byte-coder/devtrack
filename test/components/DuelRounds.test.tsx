import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import DuelRounds, { GUEST_ROUNDS } from "@/components/compare/DuelRounds";
import { ROUNDS, type DuelRound } from "@/lib/duel";

// Every number is unique, so a leaked one can be spotted in the HTML.
const rounds: DuelRound[] = ROUNDS.map(({ key, label, unit }, i) => ({
  key,
  label,
  unit,
  left: 7000 + i,
  right: 5000 + i,
  winner: "left",
  leftShare: 0.58,
}));

describe("DuelRounds", () => {
  it("shows every round to signed-in visitors", () => {
    render(<DuelRounds rounds={rounds} leftLogin="ann" rightLogin="bob" />);
    expect(screen.getAllByText(/@ann wins/)).toHaveLength(rounds.length);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("keeps the locked numbers out of a guest's page", () => {
    const { container } = render(
      <DuelRounds
        rounds={rounds}
        leftLogin="ann"
        rightLogin="bob"
        signInHref="/auth/signin?callbackUrl=%2Fcompare%2Fann-vs-bob"
      />
    );
    expect(screen.getAllByText(/@ann wins/)).toHaveLength(GUEST_ROUNDS);
    expect(
      screen
        .getByRole("link", { name: /Sign in to see all 8 rounds/ })
        .getAttribute("href")
    ).toBe("/auth/signin?callbackUrl=%2Fcompare%2Fann-vs-bob");
    // The rounds are still named, so the reader knows what they'd get.
    expect(screen.getByText("Pull requests")).toBeTruthy();
    rounds.slice(GUEST_ROUNDS).forEach((round, i) => {
      const n = GUEST_ROUNDS + i;
      expect(round.left).toBe(7000 + n);
      expect(container.innerHTML).not.toContain(`7,00${n}`);
      expect(container.innerHTML).not.toContain(`5,00${n}`);
    });
  });
});
