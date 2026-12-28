import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import RepoHealthPanel from "../../src/components/RepoHealthPanel";
import type { RepoHealthScore } from "../../src/types/repo-health";

vi.mock("@/components/Link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const health: RepoHealthScore = {
  repo: "acme/payment-service",
  score: 68,
  grade: "yellow",
  signals: {
    commitFrequency: 5,
    prMergeRate: 0.8,
    avgPrOpenTimeHours: 84,
    openIssuesCount: 3,
    daysSinceLastCommit: 15,
    contributorCount: null,
    documentationScore: null,
  },
};

const metrics = en.repoHealth.breakdown.metrics;

describe("RepoHealthPanel", () => {
  function renderPanel(ui: React.ReactElement) {
    return render(
      <NextIntlClientProvider locale="en" messages={en}>
        {ui}
      </NextIntlClientProvider>
    );
  }

  afterEach(() => {
    cleanup();
  });

  it("shows the same points per dimension as the explorer's breakdown", () => {
    renderPanel(<RepoHealthPanel health={health} isOpen onClose={vi.fn()} />);

    expect(
      screen.getByRole("dialog", { name: "Health Breakdown" })
    ).toBeInTheDocument();
    expect(screen.getByText("payment-service")).toBeInTheDocument();
    expect(screen.getByText("68")).toBeInTheDocument();

    // Points out of the explorer's weights (25/25/20/15/15), not a flat /20
    // that never added up to the score.
    const points = (label: string) =>
      screen.getByText(label).closest("li")?.textContent ?? "";
    expect(points(metrics.commitFrequency.label)).toContain("13/25");
    expect(points(metrics.prMergeRate.label)).toContain("20/25");
    expect(points(metrics.prTurnaround.label)).toContain("12/20");
    expect(points(metrics.openIssues.label)).toContain("13/15");
    expect(points(metrics.recentActivity.label)).toContain("10/15");

    // A missed target is spelled out under its row.
    expect(screen.getByText(metrics.commitFrequency.tip)).toBeInTheDocument();

    // The API never measures these, so they are not listed at all.
    expect(screen.queryByText("Contributor Activity")).toBeNull();
    expect(screen.queryByText("Documentation Quality")).toBeNull();
  });

  it("links to the explorer with this repository selected", () => {
    renderPanel(<RepoHealthPanel health={health} isOpen onClose={vi.fn()} />);
    expect(
      screen.getByRole("link", { name: "Full Analysis →" })
    ).toHaveAttribute(
      "href",
      "/dashboard/repo-health?repo=acme%2Fpayment-service"
    );
  });

  it("names the window the score was computed for", () => {
    renderPanel(
      <RepoHealthPanel health={health} isOpen onClose={vi.fn()} days={7} />
    );
    expect(
      screen.getByText("Score based on activity in the last 7 days.")
    ).toBeInTheDocument();
  });

  it("renders nothing while the panel is closed", () => {
    renderPanel(
      <RepoHealthPanel health={health} isOpen={false} onClose={vi.fn()} />
    );

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText("Health Breakdown")).not.toBeInTheDocument();
  });

  it("labels sampled PR statistics", () => {
    renderPanel(
      <RepoHealthPanel
        health={{
          ...health,
          signals: { ...health.signals, prStatsSampled: true },
        }}
        isOpen
        onClose={vi.fn()}
      />
    );
    expect(screen.getByText(en.repoHealth.prStatsSampled)).toBeInTheDocument();
  });

  it("explains when PR statistics could not be fully retrieved", () => {
    renderPanel(
      <RepoHealthPanel
        health={{
          ...health,
          signals: {
            ...health.signals,
            prMergeRate: null,
            avgPrOpenTimeHours: null,
            prStatsIncomplete: true,
          },
        }}
        isOpen
        onClose={vi.fn()}
      />
    );
    expect(
      screen.getByText(en.repoHealth.prStatsIncomplete)
    ).toBeInTheDocument();
    expect(screen.getAllByText("Not measured")).toHaveLength(2);
  });

  it("shows PR turnaround as not measured, not full points, when no PR has closed", () => {
    renderPanel(
      <RepoHealthPanel
        health={{
          ...health,
          signals: { ...health.signals, avgPrOpenTimeHours: null },
        }}
        isOpen
        onClose={vi.fn()}
      />
    );

    const row = screen.getByText(metrics.prTurnaround.label).closest("li");
    expect(row).toHaveTextContent("Not measured");
    expect(row).not.toHaveTextContent("/20");
  });

  it("shows the merge rate as not measured, not 0 points, when no PR was opened", () => {
    renderPanel(
      <RepoHealthPanel
        health={{
          ...health,
          signals: { ...health.signals, prMergeRate: null },
        }}
        isOpen
        onClose={vi.fn()}
      />
    );

    const row = screen.getByText(metrics.prMergeRate.label).closest("li");
    expect(row).toHaveTextContent("Not measured");
    expect(row).not.toHaveTextContent("0/25");
  });

  it("moves focus to the close button and gives it back on close", () => {
    const opener = document.createElement("button");
    document.body.appendChild(opener);
    opener.focus();

    const { rerender } = renderPanel(
      <RepoHealthPanel health={health} isOpen onClose={vi.fn()} />
    );
    expect(screen.getByRole("button", { name: "Close panel" })).toHaveFocus();

    rerender(
      <NextIntlClientProvider locale="en" messages={en}>
        <RepoHealthPanel health={health} isOpen={false} onClose={vi.fn()} />
      </NextIntlClientProvider>
    );
    expect(opener).toHaveFocus();
    opener.remove();
  });

  it("keeps Tab inside the dialog", () => {
    renderPanel(<RepoHealthPanel health={health} isOpen onClose={vi.fn()} />);
    const close = screen.getByRole("button", { name: "Close panel" });
    const link = screen.getByRole("link", { name: "Full Analysis →" });

    link.focus();
    fireEvent.keyDown(document, { key: "Tab" });
    expect(close).toHaveFocus();

    fireEvent.keyDown(document, { key: "Tab", shiftKey: true });
    expect(link).toHaveFocus();
  });

  it("calls onClose when the close button is clicked", () => {
    const onClose = vi.fn();
    renderPanel(<RepoHealthPanel health={health} isOpen onClose={onClose} />);

    fireEvent.click(screen.getByRole("button", { name: "Close panel" }));

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when the backdrop is clicked", () => {
    const onClose = vi.fn();
    renderPanel(<RepoHealthPanel health={health} isOpen onClose={onClose} />);

    const dialog = screen.getByRole("dialog");
    const backdrop = dialog.firstElementChild;
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop as HTMLElement);

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("calls onClose when Escape is pressed", () => {
    const onClose = vi.fn();
    renderPanel(<RepoHealthPanel health={health} isOpen onClose={onClose} />);

    fireEvent.keyDown(document, { key: "Escape" });

    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("removes the Escape key listener when unmounted", () => {
    const removeListener = vi.spyOn(document, "removeEventListener");
    const { unmount } = renderPanel(
      <RepoHealthPanel health={health} isOpen onClose={vi.fn()} />
    );

    unmount();

    expect(removeListener).toHaveBeenCalledWith(
      "keydown",
      expect.any(Function)
    );
    removeListener.mockRestore();
  });

  it("renders Spanish strings when Spanish messages are provided", () => {
    render(
      <NextIntlClientProvider locale="es" messages={es}>
        <RepoHealthPanel health={health} isOpen onClose={vi.fn()} />
      </NextIntlClientProvider>
    );
    expect(
      screen.getByRole("dialog", { name: "Desglose de salud" })
    ).toBeInTheDocument();
    expect(
      screen.getByText(es.repoHealth.breakdown.metrics.commitFrequency.label)
    ).toBeInTheDocument();
    expect(screen.getByText("Tasa de fusión de PR")).toBeInTheDocument();
  });
});
