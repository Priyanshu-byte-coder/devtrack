import { render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import TopBoardView from "@/components/top/TopBoardView";

const baseProps = {
  kind: "language" as const,
  crumb: "Rust",
  path: "/top/rust",
  title: "Top Rust developers",
  intro: "The most-followed GitHub users who write Rust, refreshed daily.",
  developers: [],
  others: { heading: "Other languages", links: [] },
};

describe("TopBoardView demo attribution", () => {
  it("labels fixture accounts and follower counts as sample data", () => {
    render(<TopBoardView {...baseProps} isDemo />);

    expect(screen.getByRole("note")).toHaveTextContent(
      "Sample data · demo mode"
    );
    expect(screen.getByRole("note")).toHaveTextContent(
      "placeholders, not live GitHub rankings"
    );
    expect(
      screen.getByText(/local sample accounts and placeholder follower counts/i)
    ).toBeInTheDocument();
  });

  it("keeps live GitHub ranking methodology without a demo warning", () => {
    render(<TopBoardView {...baseProps} />);

    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(
      screen.getByText(/GitHub's own user search for Rust/)
    ).toBeInTheDocument();
  });
});
