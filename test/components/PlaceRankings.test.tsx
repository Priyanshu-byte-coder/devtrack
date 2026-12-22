import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import PlaceRankings from "@/components/leaderboard/PlaceRankings";
import { qualifyingPlaces } from "@/lib/leaderboard-places";

vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} }));

describe("Places podium", () => {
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
    const podium = within(
      screen.getByRole("region", { name: "Top three places" })
    );
    expect(
      podium.getByRole("link", { name: "1st place, alpha" })
    ).toBeVisible();
    expect(podium.getByRole("link", { name: "1st place, beta" })).toBeVisible();
    expect(
      podium.getByRole("link", { name: "3rd place, gamma" })
    ).toBeVisible();
    const ordinals = podium
      .getAllByRole("listitem")
      .map(
        (item) =>
          item.querySelector(".font-pixel[aria-hidden=true]:has(span)")
            ?.textContent
      );
    expect(ordinals).toEqual(["1st", "1st", "3rd"]);
  });
});
