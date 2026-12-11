import React from "react";
import "@testing-library/jest-dom/vitest";
import { NextIntlClientProvider } from "next-intl";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DailyBreakdownSheet from "@/components/DailyBreakdownSheet";
import en from "../messages/en.json";

const fetchMock = vi.fn();

const firstDay = "2026-12-01";
const secondDay = "2026-12-02";
const emptyDay = "2026-12-03";
const heatmapData = { [firstDay]: 2, [secondDay]: 1 };

function sheet(
  accountId: string | null,
  date: string | null = firstDay,
  timezone = "Asia/Kolkata"
) {
  return (
    <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
      <DailyBreakdownSheet
        date={date}
        accountId={accountId}
        timezone={timezone}
        onClose={vi.fn()}
        heatmapData={heatmapData}
      />
    </NextIntlClientProvider>
  );
}

function deferredRequest() {
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;
  const response = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  fetchMock.mockReturnValueOnce(response);
  return {
    succeed: (repo: string) =>
      act(async () => {
        resolve(
          Response.json({
            repos: [
              { repo, count: 1, url: `https://github.com/example/${repo}` },
            ],
          })
        );
      }),
    fail: () =>
      act(async () => {
        reject(new Error("Daily contributions request failed"));
      }),
  };
}

describe("DailyBreakdownSheet", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    fetchMock.mockReset();
  });

  it("sends the selected GitHub account with the daily request", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ repos: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(sheet("gh-work"));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const requestUrl = new URL(fetchMock.mock.calls[0][0], "http://localhost");
    expect(requestUrl.pathname).toBe("/api/metrics/contributions/daily");
    expect(requestUrl.searchParams.get("date")).toBe("2026-12-01");
    expect(requestUrl.searchParams.get("timezone")).toBe("Asia/Kolkata");
    expect(requestUrl.searchParams.get("accountId")).toBe("gh-work");
  });

  it("keeps the primary account request backward compatible", async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ repos: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    render(sheet(null));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const requestUrl = new URL(fetchMock.mock.calls[0][0], "http://localhost");
    expect(requestUrl.searchParams.get("date")).toBe("2026-12-01");
    expect(requestUrl.searchParams.get("timezone")).toBe("Asia/Kolkata");
    expect(requestUrl.searchParams.has("accountId")).toBe(false);
  });

  it("keeps the newly selected day's rows after closing and reopening", async () => {
    vi.stubGlobal("fetch", fetchMock);
    const older = deferredRequest();
    const current = deferredRequest();
    const { rerender } = render(sheet(null));

    rerender(sheet(null, null));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    rerender(sheet(null, secondDay));
    await current.succeed("current-day");
    expect(
      screen.getByRole("link", { name: /current-day/ })
    ).toBeInTheDocument();

    await older.succeed("old-day");
    expect(
      screen.getByRole("link", { name: /current-day/ })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: /old-day/ })
    ).not.toBeInTheDocument();
  });

  it.each([
    ["account", "gh-work", "Asia/Kolkata"],
    ["timezone", null, "America/Los_Angeles"],
  ] as const)(
    "ignores a stale failure after changing the %s",
    async (_, accountId, timezone) => {
      vi.stubGlobal("fetch", fetchMock);
      const older = deferredRequest();
      const current = deferredRequest();
      const { rerender } = render(sheet(null));

      rerender(sheet(accountId, firstDay, timezone));
      await older.fail();
      expect(
        screen.queryByText(en.activity.dailyBreakdown.empty)
      ).not.toBeInTheDocument();

      await current.succeed("current-scope");
      expect(
        screen.getByRole("link", { name: /current-scope/ })
      ).toBeInTheDocument();
    }
  );

  it("keeps a zero-activity day empty when an earlier request succeeds", async () => {
    vi.stubGlobal("fetch", fetchMock);
    const older = deferredRequest();
    const { rerender } = render(sheet(null));

    rerender(sheet(null, emptyDay));
    expect(
      screen.getByText(en.activity.dailyBreakdown.empty)
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await older.succeed("old-day");
    expect(
      screen.getByText(en.activity.dailyBreakdown.empty)
    ).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
