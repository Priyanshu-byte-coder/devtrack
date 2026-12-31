import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import es from "../messages/es.json";
import RepoComparisonError from "@/app/dashboard/repo-comparison/error";
import DiffTrendChart from "@/components/DiffTrendChart";
import IssueMetrics from "@/components/IssueMetrics";
import RepoAnalyticsExplorer from "@/components/repo-analytics/RepoAnalyticsExplorer";
import RepoAnalyticsSheet from "@/components/repo-analytics/RepoAnalyticsSheet";

vi.mock("@/components/kart/KartScreen", async () => ({
  default: (await import("@/components/kart/Kart")).default,
}));

const RAW = "Failed to fetch";

function show(ui: React.ReactElement, locale: "en" | "es") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={locale === "en" ? en : (es as unknown as typeof en)}
    >
      {ui}
    </NextIntlClientProvider>
  );
}

describe.each(["en", "es"] as const)("a lost connection in %s", (locale) => {
  const words = locale === "en" ? en : es;

  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError(RAW)));
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    [
      "lines changed",
      <DiffTrendChart key="d" />,
      words.repositories.diffTrend.failedToLoad,
    ],
    [
      "issues",
      <IssueMetrics key="i" />,
      words.pullRequests.issueAnalytics.loadError,
    ],
    [
      "repositories",
      <RepoAnalyticsExplorer key="r" />,
      words.hq.repos.loadFailed,
    ],
    [
      "one repository",
      <RepoAnalyticsSheet
        key="s"
        repoFullName="dev/app"
        open
        onClose={() => {}}
      />,
      words.repositories.analyticsSheet.loadError,
    ],
  ])("says so in the reader's words: %s", async (_name, ui, message) => {
    const { container } = show(ui, locale);

    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(container.textContent).not.toContain(RAW);
  });

  it("keeps the technical message off the repo comparison error page", () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("Cannot read properties of undefined");

    const { container } = show(
      <RepoComparisonError error={error} reset={() => {}} />,
      locale
    );

    expect(
      screen.getByText(words.repoComparison.error.description)
    ).toBeInTheDocument();
    expect(container.textContent).not.toContain(error.message);
    expect(log.mock.calls.some((call) => call.includes(error))).toBe(true);
  });
});
