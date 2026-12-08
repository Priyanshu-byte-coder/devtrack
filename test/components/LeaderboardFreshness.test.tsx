import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import LeaderboardFreshness from "@/components/leaderboard/LeaderboardFreshness";

describe("LeaderboardFreshness", () => {
  it("identifies the static fixture as demo data instead of a stale update", () => {
    render(
      <LeaderboardFreshness generatedAt="2026-01-01T00:00:00.000Z" isDemo />
    );

    expect(screen.getByText("Sample data · demo mode")).toBeInTheDocument();
    expect(screen.queryByText(/updated/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/jan 1, 2026/i)).not.toBeInTheDocument();
  });

  it("keeps the generated timestamp for the live leaderboard", () => {
    render(<LeaderboardFreshness generatedAt="2026-02-01T00:30:00.000Z" />);

    expect(
      screen.getByText("Updated Feb 1, 2026, 12:30 AM UTC")
    ).toBeInTheDocument();
    expect(screen.queryByText(/sample data/i)).not.toBeInTheDocument();
  });
});
