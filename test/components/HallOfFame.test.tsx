import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import HallOfFame from "@/components/profile/HallOfFame";
import messages from "../../messages/en.json";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

vi.mock("@/components/profile/HallOfFameShare", () => ({
  default: () => null,
}));

afterEach(cleanup);

const show = (props: Partial<React.ComponentProps<typeof HallOfFame>> = {}) =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <HallOfFame
        data={data}
        isOwner={false}
        showOpenSource={false}
        {...props}
      />
    </NextIntlClientProvider>
  );

const data: HallOfFameData = {
  login: "octo-dev",
  ranked: true,
  rank: 3,
  total: 50,
  tier: "gold",
  bestTier: "gold",
  score: 100,
  level: 10,
  stats: {
    commits: 100,
    prs: 10,
    reviews: 5,
    bestStreak: 7,
    openSourcePrs: 1,
    bestRank: 3,
    activeDays: 140,
    repos: 4,
    openSourceOwners: 1,
    topRepoStars: 1000,
    level: 10,
  },
  orgs: [{ owner: "vercel", mergedPrs: 1, maxStars: 1000 }],
};

describe("HallOfFame shelf", () => {
  it("leaves out the trophies of hidden stats and counts only the rest", () => {
    const { commits: _c, bestStreak: _s, ...stats } = data.stats;
    const { container } = show({ data: { ...data, stats } });

    expect(
      screen.queryByRole("heading", { name: /^Commits/ })
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /^Best streak/ })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Reviews/ })).toHaveTextContent(
      "Code reviews, all time"
    );
    expect(container).toHaveTextContent("of 54 badge tiers");
  });

  it("puts the closest badge first and says what it still takes", () => {
    // 140 of 150 active days: the furthest along of all.
    show();
    const [first, second] = screen.getAllByRole("listitem");
    expect(within(first).getByText("Closest")).toBeVisible();
    expect(first).toHaveTextContent("All year round");
    expect(first).toHaveTextContent("150 active days in a year for Gold");
    expect(within(first).getByRole("progressbar")).toHaveAccessibleName(
      "All year round: progress to Gold"
    );
    expect(second).toHaveTextContent("400 more commits for Silver");
    expect(screen.getAllByText("Closest")).toHaveLength(1);
  });

  it("names every progress bar after its badge", () => {
    show({ data: { ...data, stats: { ...data.stats, commits: 10000 } } });
    const names = screen
      .getAllByRole("progressbar")
      .map((bar) => bar.getAttribute("aria-label"));
    expect(new Set(names).size).toBe(11);
    expect(names).toContain("Commits: top tier reached");
    expect(names).toContain("Reviews: progress to Silver");
  });

  it("marks none as closest before anything has begun", () => {
    show({
      data: {
        ...data,
        stats: { commits: 0, prs: null, reviews: 0, bestRank: null },
      },
    });
    expect(screen.queryByText("Closest")).not.toBeInTheDocument();
    expect(screen.getAllByText("Locked")).toHaveLength(4);
    expect(screen.getByText("100 commits for Bronze")).toBeVisible();
    expect(screen.getByText("5 pull requests for Bronze")).toBeVisible();
    expect(screen.getByText("Reach the top 100 for Bronze")).toBeVisible();
  });

  it("can be linked to from the dashboard", () => {
    const { container } = show();
    expect(container.querySelector("#badges")).toHaveAccessibleName(
      "Hall of Fame"
    );
  });
});

describe("HallOfFame open-source row visibility", () => {
  it("shows project logos when the member has opted in", () => {
    show({ showOpenSource: true });

    expect(screen.getByRole("heading", { name: "Open source" })).toBeVisible();
    expect(screen.getByRole("link", { name: "vercel" })).toHaveAttribute(
      "href",
      "https://github.com/vercel"
    );
  });

  it("hides the complete project row when the member has opted out", () => {
    show();

    expect(
      screen.queryByRole("heading", { name: "Open source" })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "vercel" })).toBeNull();
  });
});
