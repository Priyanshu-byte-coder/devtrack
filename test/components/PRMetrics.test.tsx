import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PRMetrics from "../../src/components/PRMetrics";
import type { PullRequestSummary } from "../../src/lib/pull-requests";

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      {ui}
    </NextIntlClientProvider>
  );
}

function summary(
  reviews: Partial<PullRequestSummary["reviews"]> = {}
): PullRequestSummary {
  return {
    range: "30d",
    opened: 4,
    merged: 3,
    mergedExternal: 0,
    closed: 1,
    stillOpen: 0,
    mergeRate: 0.75,
    medianHoursToMerge: 5,
    medianHoursToFirstReview: 2,
    p90HoursToFirstReview: 6,
    medianHoursApprovalToMerge: 3,
    p90HoursApprovalToMerge: 9,
    medianReviewCycles: 1.5,
    p90ReviewCycles: 2,
    additions: 420,
    deletions: 96,
    medianPRSize: 516,
    largePRCount: 1,
    largePRShare: 1 / 3,
    smallPRMedianHours: 2,
    largePRMedianHours: 8,
    sampled: false,
    openNow: 0,
    draftsNow: 0,
    weeks: [{ weekStart: "2026-11-02", opened: 4, merged: 3 }],
    repos: [{ repo: "demo/repo", opened: 4, merged: 3 }],
    openList: [],
    recentMerged: [],
    reviews: {
      total: 9,
      prsReviewed: 6,
      participationRate: 1.5,
      sampled: false,
      approved: 5,
      changesRequested: 1,
      commented: 3,
      topRepos: [{ repo: "o/x", count: 9 }],
      ...reviews,
    },
  };
}

function reply(body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status: 200,
      headers: { "content-type": "application/json" },
    })
  );
}

describe("PRMetrics review participation", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("shows PRs reviewed and the participation ratio", async () => {
    fetchMock.mockReturnValue(reply({ summary: summary() }));
    renderWithIntl(<PRMetrics />);

    const reviewed = await screen.findByTitle(
      "PRs where you left a review comment or approval"
    );
    expect(within(reviewed).getByText("6")).toBeInTheDocument();
    expect(within(reviewed).getByText("PRs reviewed")).toBeInTheDocument();
    const ratio = screen
      .getByText(/^PRs reviewed for every PR you opened\.$/)
      .closest("p");
    expect(ratio).toHaveTextContent(
      "1.5 PRs reviewed for every PR you opened."
    );
    expect(ratio).not.toHaveTextContent("%");
  });

  it("ignores a slower response from the previously selected range", async () => {
    localStorage.removeItem("devtrack:pr-metrics:range");
    let finishFirst!: (value: Response) => void;
    fetchMock
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finishFirst = resolve;
        })
      )
      .mockReturnValueOnce(
        reply({
          summary: { ...summary({ prsReviewed: 2 }), range: "7d" },
        })
      );
    renderWithIntl(<PRMetrics />);

    fireEvent.click(screen.getByRole("button", { name: "7d" }));
    const reviewed = await screen.findByTitle(
      "PRs where you left a review comment or approval"
    );
    expect(within(reviewed).getByText("2")).toBeInTheDocument();

    await act(async () => {
      finishFirst(
        new Response(JSON.stringify({ summary: summary({ prsReviewed: 9 }) }))
      );
    });

    expect(within(reviewed).getByText("2")).toBeInTheDocument();
    expect(within(reviewed).queryByText("9")).not.toBeInTheDocument();
    localStorage.removeItem("devtrack:pr-metrics:range");
  });

  it("keeps the previous range dimmed until the selected range loads", async () => {
    localStorage.removeItem("devtrack:pr-metrics:range");
    let finishNext!: (value: Response) => void;
    fetchMock
      .mockReturnValueOnce(reply({ summary: summary() }))
      .mockReturnValueOnce(
        new Promise<Response>((resolve) => {
          finishNext = resolve;
        })
      );
    renderWithIntl(<PRMetrics />);

    const reviewTitle = "PRs where you left a review comment or approval";
    const previous = await screen.findByTitle(reviewTitle);
    fireEvent.click(screen.getByRole("button", { name: "7d" }));

    const pending = screen.getByTitle(reviewTitle);
    expect(pending).toBe(previous);
    expect(within(pending).getByText("6")).toBeInTheDocument();
    expect(pending.closest('[aria-busy="true"]')).toHaveClass("opacity-60");

    await act(async () => {
      finishNext(
        new Response(
          JSON.stringify({
            summary: { ...summary({ prsReviewed: 2 }), range: "7d" },
          })
        )
      );
    });

    const updated = screen.getByTitle(reviewTitle);
    expect(within(updated).getByText("2")).toBeInTheDocument();
    expect(updated.closest('[aria-busy="false"]')).not.toHaveClass(
      "opacity-60"
    );
    localStorage.removeItem("devtrack:pr-metrics:range");
  });

  it("shows a ratio below one", async () => {
    fetchMock.mockReturnValue(
      reply({
        summary: summary({ total: 3, prsReviewed: 2, participationRate: 0.5 }),
      })
    );
    renderWithIntl(<PRMetrics />);

    const ratio = (
      await screen.findByText(/^PRs reviewed for every PR you opened\.$/)
    ).closest("p");
    expect(ratio).toHaveTextContent(
      "0.5 PRs reviewed for every PR you opened."
    );
  });

  it("uses the singular for a ratio of exactly one", async () => {
    fetchMock.mockReturnValue(
      reply({
        summary: summary({ total: 5, prsReviewed: 4, participationRate: 1 }),
      })
    );
    renderWithIntl(<PRMetrics />);

    const ratio = (
      await screen.findByText(/^PR reviewed for every PR you opened\.$/)
    ).closest("p");
    expect(ratio).toHaveTextContent("1 PR reviewed for every PR you opened.");
  });

  it("keeps a small ratio above zero", async () => {
    fetchMock.mockReturnValue(
      reply({
        summary: {
          ...summary({
            total: 1,
            prsReviewed: 1,
            participationRate: 1 / 30,
          }),
          opened: 30,
        },
      })
    );
    renderWithIntl(<PRMetrics />);

    const ratio = (
      await screen.findByText(/^PRs reviewed for every PR you opened\.$/)
    ).closest("p");
    expect(ratio).toHaveTextContent(
      "0.03 PRs reviewed for every PR you opened."
    );
  });

  it("marks a sampled count as a lower bound", async () => {
    fetchMock.mockReturnValue(
      reply({
        summary: summary({ total: 140, prsReviewed: 80, sampled: true }),
      })
    );
    renderWithIntl(<PRMetrics />);

    expect(await screen.findByText("80+")).toBeInTheDocument();
    expect(
      screen.getByText(
        /^PRs reviewed for every PR you opened \(latest 100 reviews\)\.$/
      )
    ).toBeInTheDocument();
  });

  it("explains the missing rate when no PRs were opened", async () => {
    fetchMock.mockReturnValue(
      reply({
        summary: {
          ...summary({ participationRate: null }),
          opened: 0,
          merged: 0,
          closed: 0,
          mergeRate: null,
          repos: [],
        },
      })
    );
    renderWithIntl(<PRMetrics />);

    expect(
      await screen.findByText(
        "Open a PR in this range to compare reviews given with PRs opened."
      )
    ).toBeInTheDocument();
  });
  it("shows review latency tiles with p90 hints", async () => {
    fetchMock.mockReturnValue(reply({ summary: summary() }));
    renderWithIntl(<PRMetrics />);

    expect(await screen.findByText("Approval to merge")).toBeInTheDocument();
    expect(screen.getByText("Review cycles")).toBeInTheDocument();
    expect(
      screen.getByText("Median by others, p90 6h, drafts excluded")
    ).toBeInTheDocument();
    expect(
      screen.getByText("Median, p90 9h, drafts excluded")
    ).toBeInTheDocument();
    expect(screen.getByText("Median, p90 2")).toBeInTheDocument();
  });

  it("drops the p90 from latency hints when there is no data", async () => {
    fetchMock.mockReturnValue(
      reply({
        summary: {
          ...summary(),
          p90HoursToFirstReview: null,
          medianHoursApprovalToMerge: null,
          p90HoursApprovalToMerge: null,
          medianReviewCycles: null,
          p90ReviewCycles: null,
        },
      })
    );
    renderWithIntl(<PRMetrics />);

    expect(await screen.findByText("Review cycles")).toBeInTheDocument();
    expect(screen.getByText("Median, by others")).toBeInTheDocument();
    expect(screen.queryByText(/p90|null/)).not.toBeInTheDocument();
  });

  it("shows PR size insights and merge-time comparisons", async () => {
    fetchMock.mockReturnValue(reply({ summary: summary() }));
    renderWithIntl(<PRMetrics />);

    expect(await screen.findByText("PR size insights")).toBeInTheDocument();
    expect(screen.getByText("Median PR size")).toBeInTheDocument();
    expect(screen.getByText("516")).toBeInTheDocument();
    expect(screen.getByText("Large PRs")).toBeInTheDocument();
    expect(screen.getByText("1")).toBeInTheDocument();
    expect(screen.getByText("33% of merged PRs")).toBeInTheDocument();
    expect(screen.getByText("Small PR merge time")).toBeInTheDocument();
    expect(screen.getByText("Large PR merge time")).toBeInTheDocument();
  });

  it("hides merge-time comparisons when either size group has insufficient data", async () => {
    fetchMock.mockReturnValue(
      reply({
        summary: {
          ...summary(),
          smallPRMedianHours: null,
          largePRMedianHours: null,
        },
      })
    );
    renderWithIntl(<PRMetrics />);

    expect(await screen.findByText("PR size insights")).toBeInTheDocument();
    expect(
      screen.getByText(
        "Merge-time comparison requires at least 3 merged PRs with valid merge times in each size group."
      )
    ).toBeInTheDocument();
    expect(screen.queryByText("Small PR merge time")).not.toBeInTheDocument();
    expect(screen.queryByText("Large PR merge time")).not.toBeInTheDocument();
  });
});
