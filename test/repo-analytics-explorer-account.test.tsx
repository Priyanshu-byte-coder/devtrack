import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../messages/en.json";
import { AccountContext } from "@/components/AccountContext";
import RepoAnalyticsExplorer from "@/components/repo-analytics/RepoAnalyticsExplorer";

function accountView(selectedAccount: string | null) {
  return (
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <AccountContext.Provider
        value={{ selectedAccount, setSelectedAccount: vi.fn() }}
      >
        <RepoAnalyticsExplorer />
      </AccountContext.Provider>
    </NextIntlClientProvider>
  );
}

function deferredResponse() {
  let resolve!: (response: Response) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<Response>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function repoResponse(name: string) {
  return Response.json({
    repos: [
      {
        id: name,
        name,
        fullName: name,
        commitCount: 2,
        createdAt: "2026-12-01T00:00:00Z",
        updatedAt: "2026-12-02T00:00:00Z",
      },
    ],
  });
}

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

    const view = render(accountView("gh-linked"));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/metrics/repo-explorer?accountId=gh-linked",
        { signal: expect.any(AbortSignal) }
      )
    );

    view.rerender(accountView(null));

    await waitFor(() =>
      expect(fetchMock).toHaveBeenLastCalledWith("/api/metrics/repo-explorer", {
        signal: expect.any(AbortSignal),
      })
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(false);
  });

  it("keeps the newer account result if the previous request finishes later", async () => {
    const previous = deferredResponse();
    const current = deferredResponse();
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(previous.promise)
      .mockReturnValueOnce(current.promise);
    vi.stubGlobal("fetch", fetchMock);

    const view = render(accountView("old-account"));
    view.rerender(accountView("new-account"));

    await act(async () => {
      current.resolve(repoResponse("current-account-repo"));
    });
    expect(screen.getAllByText("current-account-repo").length).toBeGreaterThan(
      0
    );

    await act(async () => {
      previous.resolve(repoResponse("old-account-repo"));
    });
    expect(screen.getAllByText("current-account-repo").length).toBeGreaterThan(
      0
    );
    expect(screen.queryAllByText("old-account-repo")).toHaveLength(0);
  });

  it("does not show a previous account error or stop the current loading state", async () => {
    const previous = deferredResponse();
    const current = deferredResponse();
    const fetchMock = vi
      .fn()
      .mockReturnValueOnce(previous.promise)
      .mockReturnValueOnce(current.promise);
    vi.stubGlobal("fetch", fetchMock);

    const view = render(accountView("old-account"));
    view.rerender(accountView("new-account"));

    await act(async () => {
      previous.reject(new Error("Previous request failed"));
    });
    expect(
      screen.queryByText(enMessages.hq.repos.loadFailed)
    ).not.toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");

    await act(async () => {
      current.resolve(repoResponse("current-account-repo"));
    });
    expect(screen.getAllByText("current-account-repo").length).toBeGreaterThan(
      0
    );
    expect(
      screen.queryByText(enMessages.hq.repos.loadFailed)
    ).not.toBeInTheDocument();
  });

  it("shows the current request error and can retry the selected account", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValueOnce(new Error("Current request failed"))
      .mockResolvedValueOnce(repoResponse("current-account-repo"));
    vi.stubGlobal("fetch", fetchMock);

    render(accountView("current-account"));

    expect(
      await screen.findByText(enMessages.hq.repos.loadFailed)
    ).toBeInTheDocument();
    expect(
      screen.queryByText("Current request failed")
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /try again/i }));
    expect(await screen.findAllByText("current-account-repo")).not.toHaveLength(
      0
    );
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/metrics/repo-explorer?accountId=current-account",
      { signal: expect.any(AbortSignal) }
    );
  });

  it("retains the localized rate-limit message", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 429 }));
    vi.stubGlobal("fetch", fetchMock);

    render(accountView("current-account"));

    expect(
      await screen.findByText(enMessages.hq.repos.rateLimited)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /try again/i })
    ).toBeInTheDocument();
  });

  it("aborts the request on unmount", async () => {
    const pending = deferredResponse();
    const fetchMock = vi.fn().mockReturnValueOnce(pending.promise);
    vi.stubGlobal("fetch", fetchMock);

    const view = render(accountView("current-account"));
    const signal: AbortSignal = fetchMock.mock.calls[0][1].signal;
    expect(signal.aborted).toBe(false);

    view.unmount();
    expect(signal.aborted).toBe(true);
    await act(async () => {
      pending.resolve(repoResponse("late-account-repo"));
    });
    expect(screen.queryAllByText("late-account-repo")).toHaveLength(0);
  });
});
