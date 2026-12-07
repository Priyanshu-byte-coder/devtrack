import React from "react";
import "@testing-library/jest-dom/vitest";
import { NextIntlClientProvider } from "next-intl";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import DailyBreakdownSheet from "@/components/DailyBreakdownSheet";
import en from "../messages/en.json";

const fetchMock = vi.fn();

function renderSheet(accountId: string | null) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <DailyBreakdownSheet
        date="2026-12-01"
        accountId={accountId}
        timezone="Asia/Kolkata"
        onClose={vi.fn()}
        heatmapData={{ "2026-12-01": 2 }}
      />
    </NextIntlClientProvider>
  );
}

describe("DailyBreakdownSheet account scope", () => {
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

    renderSheet("gh-work");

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

    renderSheet(null);

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const requestUrl = new URL(fetchMock.mock.calls[0][0], "http://localhost");
    expect(requestUrl.searchParams.get("date")).toBe("2026-12-01");
    expect(requestUrl.searchParams.get("timezone")).toBe("Asia/Kolkata");
    expect(requestUrl.searchParams.has("accountId")).toBe(false);
  });
});
