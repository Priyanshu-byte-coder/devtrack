import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PlaceRankings from "@/components/leaderboard/PlaceRankings";
import { qualifyingPlaces } from "@/lib/leaderboard-places";

vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} }));

describe("Places towers", () => {
  it("uses shared ranks for the visible ordinals and link names", () => {
    const standings = qualifyingPlaces(
      [
        { key: "alpha", total: 10 },
        { key: "beta", total: 10 },
        { key: "gamma", total: 6 },
      ].map(({ key, total }) => ({
        key,
        total,
        rank: 0,
        players: 2,
        top: [],
        filter: { college: key },
      }))
    );
    render(
      <PlaceRankings
        kind="college"
        standings={standings}
        mine={null}
        pending={null}
        waiting={0}
        metric={{ label: "Commits", unit: "commits" }}
        signedIn={false}
        yours={[]}
        kindHref={() => "/leaderboard/places"}
        boardHref={(filter) => `/leaderboard?college=${filter.college}`}
      />
    );
    const towers = within(screen.getByRole("region", { name: "The top ten" }));
    const names = towers
      .getAllByRole("link")
      .map((link) =>
        link.textContent?.match(/(\d[a-z]{2}) place: ([a-z]+)/)?.slice(1)
      );
    expect(names).toEqual([
      ["1st", "alpha"],
      ["1st", "beta"],
      ["3rd", "gamma"],
    ]);
  });
});
