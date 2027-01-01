import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import IssueMetrics from "../../src/components/IssueMetrics";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: null }),
}));

const issuesData = {
  opened: 12,
  closed: 9,
  currentlyOpen: 4,
  avgCloseTimeDays: 3,
  trend: 2,
  mostActiveRepo: "devtrack",
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe("IssueMetrics", () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/metrics/issues")) {
        return Promise.resolve({
          status: 200,
          ok: true,
          headers: { get: () => null },
          json: () => Promise.resolve(issuesData),
        });
      }
      return Promise.reject(new Error("Unknown URL"));
    }) as any;
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("renders the four stat tiles with their values", async () => {
    renderWithIntl(<IssueMetrics />);
    await waitFor(() => expect(screen.getByText("Opened (30d)")).toBeVisible());
    expect(screen.getByText("Closed (30d)")).toBeVisible();
    expect(screen.getByText("Still open")).toBeVisible();
    expect(screen.getByText("Avg close time")).toBeVisible();
    expect(screen.getByText("12")).toBeVisible();
    expect(screen.getByText("9")).toBeVisible();
    expect(screen.getByText("4")).toBeVisible();
    expect(screen.getByText("3d")).toBeVisible();
    expect(screen.getByText("Most active repo")).toBeVisible();
    expect(screen.getByText("devtrack")).toBeVisible();
    expect(screen.getByText("\u2191 2 more than last month")).toBeVisible();
  });

  it("explains sampled results without showing a raw API tooltip", async () => {
    (global.fetch as any).mockImplementation(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: () =>
          Promise.resolve({
            ...issuesData,
            complete: false,
            partialReason:
              "Issue metrics use only the first 100 GitHub Search results",
          }),
      })
    );

    renderWithIntl(<IssueMetrics />);

    const notice = await screen.findByText(
      enMessages.pullRequests.issueAnalytics.partialResults
    );
    expect(notice).toHaveAttribute("role", "status");
    expect(notice).toBeVisible();
    expect(notice).not.toHaveAttribute("title");
  });

  it("keeps the tiles and hides the trend when the comparison is unavailable", async () => {
    (global.fetch as any).mockImplementation(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        json: async () => ({
          ...issuesData,
          trendAvailable: false,
          complete: false,
        }),
      })
    );
    renderWithIntl(<IssueMetrics />);
    expect(await screen.findByText("Opened (30d)")).toBeVisible();
    expect(screen.getByText("12")).toBeVisible();
    expect(
      screen.queryByText("↑ 2 more than last month")
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toBeVisible();
  });

  it("renders the card in Spanish", async () => {
    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <IssueMetrics />
      </NextIntlClientProvider>
    );
    await waitFor(() =>
      expect(screen.getByText("Abiertos (30 d)")).toBeVisible()
    );
    expect(screen.getByText("Anal\u00edtica de issues")).toBeVisible();
    expect(screen.getByText("Repo m\u00e1s activo")).toBeVisible();
    expect(
      screen.getByText("\u2191 2 m\u00e1s que el mes pasado")
    ).toBeVisible();
  });

  it("shows the empty state when there are no issues", async () => {
    (global.fetch as any).mockImplementation(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: () =>
          Promise.resolve({
            opened: 0,
            closed: 0,
            currentlyOpen: 0,
            avgCloseTimeDays: 0,
            trend: 0,
            mostActiveRepo: null,
          }),
      })
    );
    renderWithIntl(<IssueMetrics />);
    await waitFor(() =>
      expect(
        screen.getByText(
          "Open or manage GitHub Issues to see issue analytics and trends here."
        )
      ).toBeVisible()
    );
    expect(screen.getByText("Explore Issues")).toBeVisible();
    expect(screen.getByText("No issue activity yet")).toBeVisible();
  });

  it("translates the empty-state title", async () => {
    (global.fetch as any).mockImplementation(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: () =>
          Promise.resolve({
            opened: 0,
            closed: 0,
            currentlyOpen: 0,
            avgCloseTimeDays: 0,
            trend: 0,
            mostActiveRepo: null,
          }),
      })
    );
    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <IssueMetrics />
      </NextIntlClientProvider>
    );
    await waitFor(() =>
      expect(
        screen.getByText(esMessages.pullRequests.issueAnalytics.emptyTitle)
      ).toBeVisible()
    );
    expect(screen.queryByText("No issue activity yet")).not.toBeInTheDocument();
  });

  it("shows a dash for close time when no issue was closed", async () => {
    (global.fetch as any).mockImplementation(() =>
      Promise.resolve({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: () =>
          Promise.resolve({
            opened: 3,
            closed: 0,
            currentlyOpen: 3,
            avgCloseTimeDays: 0,
            trend: 0,
            mostActiveRepo: "devtrack",
          }),
      })
    );
    renderWithIntl(<IssueMetrics />);
    await waitFor(() =>
      expect(screen.getByText("Avg close time")).toBeVisible()
    );
    expect(screen.getByText("—")).toBeVisible();
    expect(screen.queryByText("0d")).not.toBeInTheDocument();
  });
});
