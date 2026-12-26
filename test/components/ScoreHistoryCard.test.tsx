import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ScoreHistoryCard from "@/components/gamification/ScoreHistoryCard";
import type { ScoreHistoryPoint } from "@/lib/gamification/queries";

const points: ScoreHistoryPoint[] = [
  { capturedOn: "2026-12-01", rank: 5, score: 700, tier: "platinum" },
  { capturedOn: "2026-12-02", rank: 3, score: 720, tier: "platinum" },
];

describe("ScoreHistoryCard", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("provides period navigation and a text alternative for chart values", () => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );

    render(
      <ScoreHistoryCard
        login="DevUser"
        period="month"
        points={points}
        locale="en"
      />
    );

    expect(
      screen.getByRole("heading", { name: "Score history" })
    ).toBeVisible();
    expect(screen.getByRole("link", { name: "Month" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(screen.getByRole("link", { name: "Week" })).toHaveAttribute(
      "href",
      "/u/DevUser?scorePeriod=week"
    );

    const table = screen.getByRole("table", {
      name: "Daily DevTrack score and rank history for @DevUser",
    });
    expect(table).toHaveTextContent("Dec 1, 2026");
    expect(table).toHaveTextContent("700");
    expect(table).toHaveTextContent("5");
    expect(table).toHaveTextContent("Dec 2, 2026");
    expect(table).toHaveTextContent("720");
    expect(table).toHaveTextContent("3");
  });

  it("shows an honest state when there are too few snapshots to chart", () => {
    render(
      <ScoreHistoryCard
        login="DevUser"
        period="all"
        points={[points[0]]}
        locale="en"
      />
    );

    expect(screen.getByRole("status")).toHaveTextContent(
      "Score history will appear after more daily snapshots are collected."
    );
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });
});
