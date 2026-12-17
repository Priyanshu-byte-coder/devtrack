import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import RepoHealthPanel from "../../src/components/RepoHealthPanel";
import type { RepoHealthScore } from "../../src/types/repo-health";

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
    contributorCount: 5,
    documentationScore: 75,
  },
};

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

  it("renders the repository health summary and all score dimensions", () => {
    renderPanel(<RepoHealthPanel health={health} isOpen onClose={vi.fn()} />);

    expect(
      screen.getByRole("dialog", { name: "Health Breakdown" })
    ).toBeInTheDocument();
    expect(screen.getByText("payment-service")).toBeInTheDocument();
    expect(screen.getByText("68")).toBeInTheDocument();

    expect(screen.getByText("Commit Activity")).toBeInTheDocument();
    expect(screen.getByText("PR Merge Rate")).toBeInTheDocument();
    expect(screen.getByText("PR Turnaround")).toBeInTheDocument();
    expect(screen.getByText("Issue Load")).toBeInTheDocument();
    expect(screen.getByText("Recent Activity")).toBeInTheDocument();
    expect(screen.getByText("Contributor Activity")).toBeInTheDocument();
    expect(screen.getByText("Documentation Quality")).toBeInTheDocument();

    expect(screen.getAllByText("10/20")).toHaveLength(4);
    expect(screen.getByText("20/20")).toBeInTheDocument();
    expect(screen.getByText("14/20")).toBeInTheDocument();
    expect(screen.getByText("15/20")).toBeInTheDocument();

    expect(screen.getByText("Good commit frequency!")).toBeInTheDocument();
    // A perfect 20/20 dimension intentionally has no helper tip.
    expect(screen.queryByText("Healthy merge rate.")).not.toBeInTheDocument();
    expect(screen.getByText("PRs are moving quickly.")).toBeInTheDocument();
    expect(
      screen.getByText("Issue backlog looks manageable.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Repo is actively maintained.")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Healthy contributor activity.")
    ).toBeInTheDocument();
    expect(screen.getByText("Documentation looks good.")).toBeInTheDocument();

    expect(
      screen.getByRole("link", { name: "Full Analysis →" })
    ).toHaveAttribute("href", "/dashboard/repo-health");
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
        health={{ ...health, signals: { ...health.signals, prStatsSampled: true } }}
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
    expect(screen.getByText(en.repoHealth.prStatsIncomplete)).toBeInTheDocument();
    expect(screen.getAllByText("Not measured")).toHaveLength(2);
  });

  it("labels unavailable contributor and documentation signals as not measured", () => {
    renderPanel(
      <RepoHealthPanel
        health={{
          ...health,
          signals: {
            ...health.signals,
            contributorCount: null,
            documentationScore: null,
          },
        }}
        isOpen
        onClose={vi.fn()}
      />
    );

    expect(screen.getAllByText("Not measured")).toHaveLength(2);
    expect(
      screen.queryByText("Encourage more contributors.")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByText("Improve README and documentation.")
    ).not.toBeInTheDocument();
  });

  it("shows PR turnaround as not measured, not 20/20, when no PR has closed", () => {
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

    // Only the merge rate is 20/20; turnaround used to be scored 20/20 too.
    expect(screen.getAllByText("Not measured")).toHaveLength(1);
    expect(screen.getAllByText("20/20")).toHaveLength(1);
  });

  it("shows the merge rate as not measured, not 0/20, when no PR was opened", () => {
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

    expect(screen.getAllByText("Not measured")).toHaveLength(1);
    expect(screen.queryByText("0/20")).not.toBeInTheDocument();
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
    expect(screen.getByText("Actividad de commits")).toBeInTheDocument();
    expect(screen.getByText("Tasa de fusión de PR")).toBeInTheDocument();
  });
});
