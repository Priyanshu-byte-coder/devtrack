// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import React from "react";
import HiScoreBoard, {
  HiScoreBoardSkeleton,
} from "@/components/landing/arcade/HiScoreBoard";

describe("HiScoreBoard", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("labels homepage fixture rankings as sample data in demo mode", () => {
    vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "true");
    render(
      <HiScoreBoard
        leaders={[
          {
            username: "playwright-user",
            scoreV2: 929,
            tier: "legend",
            streak: 12,
          },
        ]}
        playerCount={1}
      />
    );

    expect(screen.getByText("Sample data · demo mode")).toBeInTheDocument();
    expect(screen.queryByText("Global · live")).not.toBeInTheDocument();
  });

  it("keeps the live label in the loading shell when demo mode is off", () => {
    vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "false");
    vi.stubEnv("PLAYWRIGHT_TEST", "false");
    render(<HiScoreBoardSkeleton />);

    expect(screen.getByText("Global · live")).toBeInTheDocument();
  });

  it("says the scores are unavailable instead of 'No players yet' when loading failed", () => {
    render(<HiScoreBoard leaders={[]} playerCount={0} unavailable />);
    expect(screen.getByText(/scores unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText(/no players yet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0 players ranked/i)).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /see the full board/i })
    ).toHaveAttribute("href", expect.stringContaining("/leaderboard"));
  });

  it("still shows the empty state for a board with no players", () => {
    render(<HiScoreBoard leaders={[]} playerCount={0} />);
    expect(screen.getByText(/no players yet/i)).toBeInTheDocument();
    expect(screen.getByText(/0 players ranked/i)).toBeInTheDocument();
  });
});
