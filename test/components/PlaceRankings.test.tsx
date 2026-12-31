import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import PlaceRankings from "@/components/leaderboard/PlaceRankings";
import { PlacePicker } from "@/components/leaderboard/PlaceScope";
import { qualifyingPlaces } from "@/lib/leaderboard-places";

vi.mock("@/lib/supabase", () => ({ supabaseAdmin: {} }));

afterEach(cleanup);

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
        unit="commits"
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
      .map((item) => item.querySelector(".lb-slab__num")?.textContent);
    expect(ordinals).toEqual(["1st", "1st", "3rd"]);
  });
});

describe("Places for signed-out visitors", () => {
  const empty = (kind: "college" | "city", signedIn = false) =>
    render(
      <PlaceRankings
        kind={kind}
        standings={[]}
        mine={null}
        pending={null}
        waiting={0}
        unit="points"
        signedIn={signedIn}
        yours={[]}
        kindHref={(by) => `/leaderboard/places?by=${by}`}
        boardHref={() => "/leaderboard"}
      />
    );

  it("invites them onto their place's team and back to this ranking", () => {
    empty("city");
    const card = within(screen.getByRole("region", { name: "Your city" }));
    expect(card.getByText(/if your GitHub profile lists/)).toHaveTextContent(
      "a location"
    );
    expect(
      card.getByRole("link", { name: "Sign in with GitHub" })
    ).toHaveAttribute(
      "href",
      "/auth/signin?callbackUrl=%2Fleaderboard%2Fplaces%3Fby%3Dcity"
    );
  });

  it("links Settings from the empty state, through sign-in for guests", () => {
    const { unmount } = empty("college");
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/auth/signin?callbackUrl=%2Fdashboard%2Fsettings%23settings-leaderboard"
    );
    unmount();
    empty("college", true);
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/dashboard/settings#settings-leaderboard"
    );
    expect(
      screen.queryByRole("link", { name: "Sign in with GitHub" })
    ).toBeNull();
  });

  it("offers sign-in under the list of boards too", () => {
    render(
      <PlacePicker
        scope="college"
        places={{ countries: [], regions: [], cities: [], colleges: [] }}
        hrefFor={() => "/leaderboard"}
        signedIn={false}
        returnTo="/leaderboard?tab=overall&scope=college"
      />
    );
    expect(
      screen.getByRole("link", { name: "Sign in with GitHub" })
    ).toHaveAttribute(
      "href",
      "/auth/signin?callbackUrl=%2Fleaderboard%3Ftab%3Doverall%26scope%3Dcollege"
    );
    expect(screen.getByRole("link", { name: "Settings" })).toBeVisible();
  });
});
