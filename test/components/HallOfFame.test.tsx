import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HallOfFame from "@/components/profile/HallOfFame";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";

vi.mock("@/components/profile/HallOfFameShare", () => ({
  default: () => null,
}));

afterEach(cleanup);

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
  },
  orgs: [{ owner: "vercel", mergedPrs: 1, maxStars: 1000 }],
};

describe("HallOfFame open-source row visibility", () => {
  it("shows project logos when the member has opted in", () => {
    render(<HallOfFame data={data} isOwner={false} showOpenSource={true} />);

    expect(screen.getByRole("heading", { name: "Open source" })).toBeVisible();
    expect(screen.getByRole("link", { name: "vercel" })).toHaveAttribute(
      "href",
      "https://github.com/vercel"
    );
  });

  it("hides the complete project row when the member has opted out", () => {
    render(<HallOfFame data={data} isOwner={false} showOpenSource={false} />);

    expect(
      screen.queryByRole("heading", { name: "Open source" })
    ).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "vercel" })).toBeNull();
  });
});
