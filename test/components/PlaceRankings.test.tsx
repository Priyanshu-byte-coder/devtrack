import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PlaceStage } from "@/components/leaderboard/PlaceRankings";
import { qualifyingPlaces } from "@/lib/leaderboard-places";

vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} }));

const standings = (totals: Record<string, number>) =>
  qualifyingPlaces(
    Object.entries(totals).map(([key, total]) => ({
      key,
      total,
      rank: 0,
      players: 2,
      top: [],
      filter: { college: key },
    }))
  );

const stage = (totals: Record<string, number>) =>
  render(
    <PlaceStage
      tape="December season"
      kind="college"
      standings={standings(totals)}
      mine={null}
      unit="commits"
      boardHref={(filter) => `/leaderboard?college=${filter.college}`}
    />
  );

describe("Places on the stage", () => {
  beforeEach(() => {
    // jsdom has none; the stage only measures itself with it.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("uses shared ranks for the visible ordinals and link names", () => {
    stage({ alpha: 10, beta: 10, gamma: 6 });
    const top = within(
      screen.getByRole("region", { name: "Top three places" })
    );
    expect(top.getByRole("link", { name: "1st place, alpha" })).toBeVisible();
    expect(top.getByRole("link", { name: "1st place, beta" })).toBeVisible();
    expect(top.getByRole("link", { name: "3rd place, gamma" })).toBeVisible();
    expect(top.getAllByText(/^Joint/).map((note) => note.textContent)).toEqual([
      "Joint 1st",
    ]);
  });

  it("waits until three places are ranked", () => {
    stage({ alpha: 10, beta: 6 });
    expect(screen.queryByRole("region")).toBeNull();
  });
});
