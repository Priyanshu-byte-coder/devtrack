import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import { getUserByGithubId } from "@/lib/supabase";
import { getLeaderboardData, type LeaderboardEntry } from "@/lib/leaderboard";
import { scoreCohort, tierForScore } from "@/lib/gamification/scoring";
import { activityStatsOf } from "@/lib/gamification/tier-plan";
import NextTierQuest from "@/components/gamification/NextTierQuest";

vi.mock("@/lib/supabase", () => ({ getUserByGithubId: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({ getLeaderboardData: vi.fn() }));

const players = [
  ["me", 6, 2, 25, 2, 1, 2],
  ["rival-1", 20, 9, 120, 15, 20, 6],
  ["rival-2", 12, 4, 60, 6, 3, 3],
  ["rival-3", 3, 1, 10, 1, 0, 1],
] as const;

/** A month board scored the way the leaderboard build scores it. */
function board() {
  const entries: LeaderboardEntry[] = players.map(
    ([username, activeDays, streak, commits, prs, reviews, repos], i) => ({
      id: `user-${i}`,
      rank: i + 1,
      username,
      avatarUrl: "",
      profileUrl: `/u/${username}`,
      streak,
      commits,
      prs,
      score: 0,
      isSponsor: false,
      activeDays,
      reviews,
      repos,
    })
  );
  const scores = scoreCohort(entries.map(activityStatsOf), "month");
  entries.forEach((entry, i) => {
    entry.scoreV2 = scores[i];
    entry.tier = tierForScore(scores[i]);
  });
  return {
    generatedAt: "2026-06-17T00:00:00.000Z",
    refreshSeconds: 3600,
    leaders: { streak: entries, commits: entries, prs: entries },
  };
}

async function renderQuest() {
  const element = await NextTierQuest({ githubId: "111" });
  if (!element) return null;
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      {element}
    </NextIntlClientProvider>
  );
}

describe("NextTierQuest", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getLeaderboardData).mockResolvedValue(board());
  });

  it("plans the signed-in player's next tier on the month board", async () => {
    vi.mocked(getUserByGithubId).mockResolvedValue({ id: "user-0" } as never);

    await renderQuest();

    expect(getLeaderboardData).toHaveBeenCalledWith(false, { period: "month" });
    expect(screen.getByRole("heading", { name: /pts to/ })).toBeInTheDocument();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(0);
  });

  it("renders nothing for a player who isn't on the board", async () => {
    vi.mocked(getUserByGithubId).mockResolvedValue({ id: "stranger" } as never);

    expect(await renderQuest()).toBeNull();
  });

  it("renders nothing when signed out", async () => {
    expect(await NextTierQuest({})).toBeNull();
    expect(getLeaderboardData).not.toHaveBeenCalled();
  });
});
