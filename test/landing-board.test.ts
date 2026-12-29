import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ getLeaderboardData: vi.fn() }));
vi.mock("@/lib/leaderboard", () => ({
  getLeaderboardData: mocks.getLeaderboardData,
}));
vi.mock("@/lib/gamification/ranking", () => ({
  // Pass entries through in score order so the test controls the result.
  rankEntriesByScoreV2: (entries: Array<{ scoreV2: number }>) =>
    [...entries].sort((a, b) => b.scoreV2 - a.scoreV2),
}));

import { fetchLandingBoard } from "@/lib/landing-board";

const entry = (username: string, scoreV2: number) => ({
  username,
  scoreV2,
  tier: "gold",
  streak: 3,
});

describe("fetchLandingBoard", () => {
  beforeEach(() => vi.clearAllMocks());

  it("returns the top ten, a building each and the player count", async () => {
    mocks.getLeaderboardData.mockResolvedValue({
      leaders: {
        a: [entry("a", 100), entry("b", 900), entry("c", 300)],
        b: [entry("d", 500), entry("e", 700), entry("f", 50)],
      },
    });
    const board = await fetchLandingBoard();
    expect(board.unavailable).toBeUndefined();
    expect(board.playerCount).toBe(6);
    expect(board.leaders.map((l) => l.username)).toEqual([
      "b",
      "e",
      "d",
      "c",
      "a",
      "f",
    ]);
    expect(board.buildings.slice(0, 2)).toEqual([
      ["b", 1, 2],
      ["e", 0.778, 2],
    ]);
  });

  it("reports a genuinely empty board as empty, not unavailable", async () => {
    mocks.getLeaderboardData.mockResolvedValue({ leaders: {} });
    const board = await fetchLandingBoard();
    expect(board).toEqual({ leaders: [], buildings: [], playerCount: 0 });
  });

  it("marks the board unavailable when the leaderboard throws", async () => {
    mocks.getLeaderboardData.mockRejectedValue(new Error("db down"));
    const board = await fetchLandingBoard();
    expect(board.unavailable).toBe(true);
  });

  it("marks the board unavailable when the leaderboard is too slow", async () => {
    mocks.getLeaderboardData.mockReturnValue(new Promise(() => {}));
    const board = await fetchLandingBoard(10);
    expect(board.unavailable).toBe(true);
    expect(board.leaders).toEqual([]);
  });
});
