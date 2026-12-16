import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../messages/en.json";
import { AccountContext } from "@/components/AccountContext";
import RepoAnalyticsExplorer from "@/components/repo-analytics/RepoAnalyticsExplorer";

describe("RepoAnalyticsExplorer account scope", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("requests repository data again when the selected account changes", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ repos: [] }),
    });
    vi.stubGlobal("fetch", fetchMock);

    const view = render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <AccountContext.Provider
          value={{ selectedAccount: "gh-linked", setSelectedAccount: vi.fn() }}
        >
          <RepoAnalyticsExplorer />
        </AccountContext.Provider>
      </NextIntlClientProvider>
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/metrics/repo-explorer?accountId=gh-linked"
      )
    );

    view.rerender(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <AccountContext.Provider
          value={{ selectedAccount: null, setSelectedAccount: vi.fn() }}
        >
          <RepoAnalyticsExplorer />
        </AccountContext.Provider>
      </NextIntlClientProvider>
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenLastCalledWith("/api/metrics/repo-explorer")
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
