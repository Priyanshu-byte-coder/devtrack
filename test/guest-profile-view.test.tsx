import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import GuestProfileView from "@/components/profile/GuestProfileView";
import type { GuestProfile } from "@/lib/guest-profile-model";
import messages from "../messages/en.json";

vi.mock("@/components/profile/PlayerCard", () => ({ default: () => null }));

const PROFILE: GuestProfile = {
  login: "Ada",
  name: null,
  bio: null,
  githubSince: "2015-01-01T00:00:00Z",
  followers: 1,
  publicRepos: 1,
  publicGists: 0,
  calendar: [],
  yearContributions: 10,
  activeDays: 5,
  streak: { current: 0, longest: 8 },
  // Commits 2 tiers, pull requests 1, reviews none, and 1 for the streak.
  lifetime: { commits: 600, prs: 6, reviews: 0 },
  reposContributed: 1,
  topRepos: [],
  topLanguages: [],
};
const show = (profile: Partial<GuestProfile> = {}) => {
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GuestProfileView
        profile={{ ...PROFILE, ...profile }}
        estimate={null}
        profileUrl="https://devtrack.example/u/ada"
        viewerLogin={null}
      />
    </NextIntlClientProvider>
  );
  return screen.getByRole("region", { name: "Rank locked" });
};

beforeEach(() => {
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

describe("guest profile invitation", () => {
  it("shows their own card with the rank locked", () => {
    const card = within(show()).getByRole("img", {
      name: "@Ada's card: rank locked",
    });
    expect(card).toHaveTextContent("@AdaRANK#?");
  });

  it("says how many badge tiers they would start with", () => {
    expect(show()).toHaveTextContent(
      "You would start with about 4 badge tiers"
    );
  });

  it("promises no badges when the totals are partial or there are none", () => {
    expect(show({ partial: true })).not.toHaveTextContent("start with");
    cleanup();
    expect(
      show({
        lifetime: { commits: 0, prs: 0, reviews: 0 },
        streak: { current: 0, longest: 0 },
      })
    ).not.toHaveTextContent("start with");
  });

  it("invites visitors to make a card too", () => {
    show();
    expect(
      screen.getByRole("link", { name: "Make your own card" })
    ).toHaveAttribute("href", "/claim");
  });
});
