import React, { type ReactNode } from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import CIAnalytics from "@/components/CIAnalytics";
import { useGoalTracker } from "@/components/GoalTracker";
import ProjectTutorClient from "@/components/ProjectTutorClient";
import {
  GitHubRateLimitError,
  githubRateLimitResponse,
} from "@/lib/github-rate-limit";
import enMessages from "../messages/en.json";
import esMessages from "../messages/es.json";

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: null }),
}));

/** The response our API routes really send when GitHub rate-limits the user. */
function rateLimited(resetAt: Date | null) {
  return githubRateLimitResponse(new GitHubRateLimitError(resetAt))!;
}

const inTenMinutes = () => new Date(Date.now() + 10 * 60_000);

function intl(locale: "en" | "es" = "en") {
  return function Intl({ children }: { children: ReactNode }) {
    return (
      <NextIntlClientProvider
        locale={locale}
        messages={locale === "en" ? enMessages : esMessages}
        timeZone="UTC"
      >
        {children}
      </NextIntlClientProvider>
    );
  };
}

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("CI Analytics when GitHub rate-limits the user", () => {
  const misleading = enMessages.pullRequests.ciAnalytics.loadError;

  it("says when the limit resets and holds Refresh until then", async () => {
    fetchMock.mockImplementation(async () => rateLimited(inTenMinutes()));
    render(<CIAnalytics />, { wrapper: intl() });

    expect(
      await screen.findByText(/GitHub API rate limit reached\. Resets at/)
    ).toBeVisible();
    expect(screen.queryByText(misleading)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Retry at/ })).toBeDisabled();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("loads the card by itself once the limit resets", async () => {
    vi.useFakeTimers();
    fetchMock
      .mockImplementationOnce(async () => rateLimited(inTenMinutes()))
      .mockImplementation(async () =>
        Response.json({
          successRate: 95,
          averageDurationMinutes: 3,
          flakiestWorkflow: null,
          totalRuns: 42,
          reposChecked: 5,
        })
      );
    render(<CIAnalytics />, { wrapper: intl() });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByText(/Resets at/)).toBeVisible();

    await act(() => vi.advanceTimersByTimeAsync(10 * 60_000));

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByText("95%")).toBeVisible();
  });

  // A clock running ahead, or a limit that outlasts its reset time, must not
  // make the card ask again in a loop.
  it.each([
    ["is unknown", () => null],
    ["has already passed", () => new Date(Date.now() - 60_000)],
  ])("offers a retry when the reset time %s", async (_label, resetAt) => {
    fetchMock.mockImplementation(async () => rateLimited(resetAt()));
    render(<CIAnalytics />, { wrapper: intl() });

    expect(
      await screen.findByText(enMessages.pullRequests.ciAnalytics.rateLimited)
    ).toBeVisible();
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fireEvent.click(
      screen.getByRole("button", {
        name: enMessages.pullRequests.errors.tryAgain,
      })
    );
    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  });
});

describe("Goals when GitHub rate-limits the sync", () => {
  it.each([
    ["en" as const, enMessages.goals.errors.rateLimit],
    ["es" as const, esMessages.goals.errors.rateLimit],
  ])(
    "shows a readable message, not the error code (%s)",
    async (locale, text) => {
      fetchMock.mockImplementation(async (url: string) =>
        url === "/api/goals/sync"
          ? rateLimited(inTenMinutes())
          : Response.json({ goals: [] })
      );
      const { result } = renderHook(() => useGoalTracker(), {
        wrapper: intl(locale),
      });
      await waitFor(() => expect(result.current.loading).toBe(false));

      await act(() => result.current.handleSync());

      expect(result.current.syncError).toBe(text);
    }
  );
});

describe("Project Tutor when GitHub rate-limits the user", () => {
  it("shows a readable message, not the error code", async () => {
    fetchMock.mockImplementation(async () => rateLimited(inTenMinutes()));
    render(<ProjectTutorClient />, { wrapper: intl() });

    fireEvent.change(screen.getByLabelText("GitHub repository URL"), {
      target: { value: "https://github.com/facebook/react" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Analyze" }));

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/GitHub is rate limiting your account/);
    expect(alert).not.toHaveTextContent("GITHUB_RATE_LIMITED");
  });
});
