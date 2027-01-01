import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import TierBoard from "@/components/leaderboard/TierBoard";
import TierSteps from "@/components/leaderboard/TierSteps";

const scrollIntoView = vi.fn();

function renderPage() {
  return render(
    <>
      <TierSteps />
      <TierBoard counts={{ gold: 1 }}>
        <ul>
          <li>ada</li>
        </ul>
      </TierBoard>
    </>
  );
}

const step = (name: RegExp) => screen.getByRole("button", { name });
const board = () => document.getElementById("ranking");

describe("picking a tier", () => {
  beforeEach(() => {
    scrollIntoView.mockClear();
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows only that tier on the board and goes there", () => {
    renderPage();
    fireEvent.click(step(/^Gold/));
    expect(board()?.dataset.pick).toBe("gold");
    expect(step(/^Gold/).getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("status").textContent).toContain("1 player");
    expect(scrollIntoView).toHaveBeenCalledOnce();
  });

  it("says so when nobody is in the tier", () => {
    renderPage();
    fireEvent.click(step(/^Legend/));
    expect(screen.getByRole("status").textContent).toContain("Nobody here yet");
  });

  it("shows every tier again, from the step or the button", () => {
    renderPage();
    fireEvent.click(step(/^Gold/));
    fireEvent.click(step(/^Gold/));
    expect(board()?.dataset.pick).toBeUndefined();
    fireEvent.click(step(/^Gold/));
    fireEvent.click(step(/Show all tiers/));
    expect(board()?.dataset.pick).toBeUndefined();
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
  });

  it("forgets the tier when the board goes away", () => {
    renderPage().unmount();
    renderPage();
    fireEvent.click(step(/^Gold/));
    cleanup();
    renderPage();
    expect(board()?.dataset.pick).toBeUndefined();
  });
});
