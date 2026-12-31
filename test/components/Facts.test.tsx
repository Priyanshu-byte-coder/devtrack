import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import Facts from "@/components/dashboard/Facts";

describe("Facts", () => {
  afterEach(() => {
    cleanup();
  });

  it("renders plain facts without tooltip buttons for backward compatibility", () => {
    render(
      <Facts
        facts={[
          { label: "Opened", value: 12, note: "Latest 100" },
          { label: "Merged", value: 9 },
        ]}
      />
    );

    expect(screen.getByText("Opened")).toBeInTheDocument();
    expect(screen.getByText("12")).toBeInTheDocument();
    expect(screen.getByText("Latest 100")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders an accessible InfoTip when tooltip is provided", () => {
    render(
      <Facts
        facts={[
          {
            label: "Merge rate",
            value: "75%",
            tooltip: {
              label: "About Merge rate",
              body: "Percentage of decided PRs that were merged.",
            },
          },
        ]}
      />
    );

    const button = screen.getByRole("button", { name: "About Merge rate" });
    const panel = document.getElementById(
      button.getAttribute("aria-controls")!
    )!;

    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(panel).toHaveAttribute("role", "tooltip");
    expect(panel).toHaveAttribute("aria-hidden", "true");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(panel).toHaveAttribute("aria-hidden", "false");
    expect(panel).toHaveTextContent(
      "Percentage of decided PRs that were merged."
    );

    fireEvent.keyDown(document, { key: "Escape" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    expect(button).toHaveFocus();
  });
});
