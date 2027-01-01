import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../../messages/en.json";
import type { OwnerBadges } from "@/lib/gamification/hall-of-fame";

const mocks = vi.hoisted(() => ({
  user: { id: "u1", github_login: "Octo-Dev" } as object | null,
  owner: vi.fn(),
}));

vi.mock("@/lib/supabase", () => ({
  getUserByGithubId: async () => mocks.user,
}));
vi.mock("@/lib/gamification/hall-of-fame", () => ({
  getHallOfFameForOwner: mocks.owner,
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  const messages = (await import("../../messages/en.json")).default;
  return {
    getTranslations: async (namespace: "badges") =>
      createTranslator({ locale: "en", messages, namespace }),
  };
});

import BadgeStrip from "@/components/gamification/BadgeStrip";

const badges: OwnerBadges = {
  login: "Octo-Dev",
  isPublic: true,
  onBoard: true,
  stats: {
    commits: 784, // 57% of the way to gold
    prs: 24, // 95% to silver
    reviews: 0,
    bestStreak: 7,
    openSourcePrs: 0,
    bestRank: null,
    activeDays: 60, // 67% to silver
    repos: 1, // 33% to bronze
    openSourceOwners: 0,
    topRepoStars: 0,
    level: 2, // 40% to bronze
  },
};

const show = async () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      {await BadgeStrip({ githubId: "42" })}
    </NextIntlClientProvider>
  );

beforeEach(() => {
  mocks.user = { id: "u1", github_login: "Octo-Dev" };
  mocks.owner.mockReset().mockResolvedValue(badges);
});
afterEach(cleanup);

describe("BadgeStrip", () => {
  it("shows the three closest badges, nearest first", async () => {
    await show();
    expect(mocks.owner).toHaveBeenCalledWith("u1", "Octo-Dev");

    const items = screen.getAllByRole("listitem");
    expect(
      items.map((li) => within(li).getByRole("heading").textContent)
    ).toEqual(["Pull requests", "All year round", "Commits"]);
    expect(items[0]).toHaveTextContent("1 more pull request for Silver");
    expect(items[2]).toHaveTextContent("216 more commits for Gold");
    expect(within(items[0]).getByText("Closest")).toBeVisible();
    expect(screen.getAllByText("Closest")).toHaveLength(1);
    expect(screen.getByRole("link")).toHaveAttribute(
      "href",
      "/u/octo-dev#badges"
    );
  });

  it("shows a private member their badges, without a link that 404s", async () => {
    mocks.owner.mockResolvedValue({
      ...badges,
      isPublic: false,
      onBoard: false,
    });
    await show();
    expect(screen.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
    expect(screen.getByText(en.badges.joinToStart)).toBeVisible();
  });

  it("shows where to start when nothing is known yet", async () => {
    mocks.owner.mockResolvedValue({
      ...badges,
      stats: {
        ...badges.stats,
        commits: null,
        prs: null,
        bestStreak: null,
        activeDays: null,
        repos: null,
        level: null,
      },
    });
    await show();
    const [first] = screen.getAllByRole("listitem");
    expect(first).toHaveTextContent("100 commits for Bronze");
    expect(screen.queryByText("Closest")).not.toBeInTheDocument();
  });

  it("disappears instead of breaking the dashboard", async () => {
    mocks.owner.mockRejectedValue(new Error("database down"));
    expect((await show()).container).toBeEmptyDOMElement();
    mocks.user = null;
    cleanup();
    expect((await show()).container).toBeEmptyDOMElement();
  });
});
