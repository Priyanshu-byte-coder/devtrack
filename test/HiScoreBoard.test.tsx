// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import React from "react";
import HiScoreBoard from "@/components/landing/arcade/HiScoreBoard";

describe("HiScoreBoard", () => {
  it("says the scores are unavailable instead of 'No players yet' when loading failed", () => {
    render(<HiScoreBoard leaders={[]} playerCount={0} unavailable />);
    expect(screen.getByText(/scores unavailable/i)).toBeInTheDocument();
    expect(screen.queryByText(/no players yet/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/0 players ranked/i)).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /see the full board/i })).toHaveAttribute(
      "href",
      expect.stringContaining("/leaderboard")
    );
  });

  it("still shows the empty state for a board with no players", () => {
    render(<HiScoreBoard leaders={[]} playerCount={0} />);
    expect(screen.getByText(/no players yet/i)).toBeInTheDocument();
    expect(screen.getByText(/0 players ranked/i)).toBeInTheDocument();
  });
});
