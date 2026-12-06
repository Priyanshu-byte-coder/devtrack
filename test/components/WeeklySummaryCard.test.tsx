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
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import WeeklySummaryCard from "@/components/WeeklySummaryCard";
import { AccountContext } from "@/components/AccountContext";
import { signIn, signOut } from "next-auth/react";

function renderWithIntl(ui: React.ReactElement) {
  return render(ui, {
    wrapper: ({ children }) => (
      <NextIntlClientProvider locale="en" messages={en}>
        {children}
      </NextIntlClientProvider>
    ),
  });
}

const sessionMock = vi.hoisted(() => ({ githubLogin: "alice" }));

vi.mock("next-auth/react", () => ({
  signOut: vi.fn().mockResolvedValue(undefined),
  signIn: vi.fn().mockResolvedValue(undefined),
  useSession: () => ({
    data: { githubLogin: sessionMock.githubLogin },
    status: "authenticated",
  }),
}));

const AI_SUMMARY_TEXT =
  "Solid weekly velocity with 14 commits and 5 merged PRs.";
const storedSummaryKey = (login: string) =>
  `devtrack:weekly-ai-summary:${login}`;

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

function deferredResponse() {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

const mockSummaryData = {
  commits: {
    current: 14,
    previous: 10,
    delta: 4,
    trend: "up" as const,
  },
  prs: {
    thisWeek: { opened: 6, merged: 5 },
    lastWeek: { opened: 4, merged: 3 },
  },
  issues: {
    thisWeek: { opened: 2, closed: 3 },
    lastWeek: { opened: 1, closed: 2 },
  },
  productivityScore: {
    current: 82,
    previous: 75,
  },
  activeDays: {
    thisWeek: 4,
    lastWeek: 3,
  },
  streak: 5,
  topRepo: "owner/cool-repo",
};

const mockZeroSummaryData = {
  commits: {
    current: 0,
    previous: 0,
    delta: 0,
    trend: "same" as const,
  },
  prs: {
    thisWeek: { opened: 0, merged: 0 },
    lastWeek: { opened: 0, merged: 0 },
  },
  activeDays: {
    thisWeek: 0,
    lastWeek: 0,
  },
  streak: 0,
  topRepo: null,
};

describe("WeeklySummaryCard", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    sessionMock.githubLogin = "alice";
    fetchMock = vi
      .fn()
      .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";

        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          return reply(200, mockSummaryData);
        }
        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return reply(200, {
            summary: "Solid weekly velocity with 14 commits and 5 merged PRs.",
          });
        }
        return reply(404, { error: "Not found" });
      });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("renders loading state with status role and aria-busy until request resolves", async () => {
    let resolvePromise: (value: Response) => void;
    const pendingPromise = new Promise<Response>((resolve) => {
      resolvePromise = resolve;
    });
    fetchMock.mockReturnValue(pendingPromise);

    renderWithIntl(<WeeklySummaryCard />);

    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Loading weekly summary")).toBeInTheDocument();
    expect(screen.queryByText("Commits")).not.toBeInTheDocument();

    resolvePromise!(
      new Response(JSON.stringify(mockSummaryData), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    expect(await screen.findByText("Commits")).toBeInTheDocument();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("tells the user when the totals are only partial", async () => {
    fetchMock.mockReturnValue(
      reply(200, {
        ...mockSummaryData,
        complete: false,
        partialReason: "GitHub search reported incomplete results",
      })
    );

    renderWithIntl(<WeeklySummaryCard />);

    expect(
      await screen.findByText(
        "Partial data: GitHub search reported incomplete results"
      )
    ).toBeInTheDocument();
  });

  it("displays error message on initial summary HTTP failure", async () => {
    fetchMock.mockReturnValue(reply(500, { error: "Internal Server Error" }));

    renderWithIntl(<WeeklySummaryCard />);

    expect(
      await screen.findByText(
        "We couldn't load your weekly summary right now. Please try again in a moment."
      )
    ).toBeInTheDocument();
  });

  it("displays error message on initial summary network rejection", async () => {
    fetchMock.mockRejectedValue(new Error("Connection error"));

    renderWithIntl(<WeeklySummaryCard />);

    expect(
      await screen.findByText(
        "We couldn't load your weekly summary right now. Please try again in a moment."
      )
    ).toBeInTheDocument();
  });

  it("renders realistic summary metrics accurately", async () => {
    renderWithIntl(<WeeklySummaryCard />);

    expect(await screen.findByText("Commits")).toBeInTheDocument();
    expect(screen.getByText("14")).toBeInTheDocument();
    expect(screen.getByText("+4")).toBeInTheDocument();
    expect(screen.getByText("PRs Merged")).toBeInTheDocument();
    expect(screen.getByText("5")).toBeInTheDocument();
    expect(screen.getByText("Issues Resolved")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
    expect(screen.getByText("Active Days")).toBeInTheDocument();
    expect(screen.getByText("4 / 7")).toBeInTheDocument();
    expect(screen.getByText("5 day streak")).toBeInTheDocument();
    expect(screen.getByText("cool-repo")).toBeInTheDocument();
    expect(screen.getByText("Productivity Score")).toBeInTheDocument();
    expect(screen.getByText("82")).toBeInTheDocument();
  });

  it("renders zero-value metrics gracefully when API returns no-data response", async () => {
    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("/api/metrics/weekly-summary")) {
        return reply(200, mockZeroSummaryData);
      }
      return reply(404, {});
    });

    renderWithIntl(<WeeklySummaryCard />);

    expect(await screen.findByText("Commits")).toBeInTheDocument();
    expect(screen.getByText("0 / 7")).toBeInTheDocument();
    expect(screen.getByText("0 day streak")).toBeInTheDocument();
    expect(screen.getByText("-")).toBeInTheDocument();
  });

  it("handles AI generation flow including payload submission and pending state", async () => {
    let resolveAiPromise: (value: Response) => void;
    const pendingAi = new Promise<Response>((resolve) => {
      resolveAiPromise = resolve;
    });

    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          return reply(200, mockSummaryData);
        }
        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return pendingAi;
        }
        return reply(404, {});
      }
    );

    renderWithIntl(<WeeklySummaryCard />);

    const generateBtn = await screen.findByRole("button", {
      name: "Generate AI summary",
    });
    fireEvent.click(generateBtn);

    expect(await screen.findByText("Generating summary…")).toBeInTheDocument();

    const postCall = fetchMock.mock.calls.find(
      ([url, init]) =>
        typeof url === "string" &&
        url.includes("/api/ai/weekly-summary") &&
        init?.method === "POST"
    );
    expect(postCall).toBeDefined();
    const payload = JSON.parse(postCall![1].body as string);
    expect(payload.commits.current).toBe(14);
    expect(payload.prs.thisWeek.merged).toBe(5);
    expect(payload.streak).toBe(5);
    expect(payload.topRepo).toBe("owner/cool-repo");

    resolveAiPromise!(
      new Response(
        JSON.stringify({
          summary: "Solid weekly velocity with 14 commits and 5 merged PRs.",
        }),
        {
          status: 200,
          headers: { "content-type": "application/json" },
        }
      )
    );

    expect(
      await screen.findByText(
        "Solid weekly velocity with 14 commits and 5 merged PRs."
      )
    ).toBeInTheDocument();
  });

  it("displays error message when AI generation endpoint fails", async () => {
    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          return reply(200, mockSummaryData);
        }
        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return reply(500, { error: "AI model unavailable" });
        }
        return reply(404, {});
      }
    );

    renderWithIntl(<WeeklySummaryCard />);

    const generateBtn = await screen.findByRole("button", {
      name: "Generate AI summary",
    });
    fireEvent.click(generateBtn);

    expect(await screen.findByText("AI model unavailable")).toBeInTheDocument();
  });

  it("offers recovery after the server releases a concurrent claim", async () => {
    const reset = new Date(Date.now() + 86_400_000).toISOString();
    fetchMock
      .mockImplementationOnce(() => reply(200, mockSummaryData))
      .mockImplementationOnce(() => reply(429, { rateLimitReset: reset }))
      .mockImplementationOnce(() =>
        reply(200, { eligible: true, rateLimitReset: null })
      )
      .mockImplementationOnce(() =>
        reply(200, { summary: AI_SUMMARY_TEXT, rateLimitReset: reset })
      );

    renderWithIntl(<WeeklySummaryCard />);
    const generate = await screen.findByRole("button", {
      name: "Generate AI summary",
    });
    fireEvent.click(generate);
    const check = await screen.findByRole("button", {
      name: "Check availability",
    });
    expect(generate).not.toBeInTheDocument();
    fireEvent.click(check);
    const retry = await screen.findByRole("button", {
      name: "Generate AI summary",
    });
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock).toHaveBeenNthCalledWith(3, "/api/ai/weekly-summary", {
      cache: "no-store",
      signal: expect.any(AbortSignal),
    });
    fireEvent.click(retry);
    expect(await screen.findByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("restores the availability action when a check never settles", async () => {
    const reset = new Date(Date.now() + 86_400_000).toISOString();
    const stalled = deferredResponse();
    const retry = deferredResponse();
    fetchMock
      .mockImplementationOnce(() => reply(200, mockSummaryData))
      .mockImplementationOnce(() => reply(429, { rateLimitReset: reset }))
      .mockReturnValueOnce(stalled.promise)
      .mockReturnValueOnce(retry.promise);

    renderWithIntl(<WeeklySummaryCard />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Generate AI summary" })
    );
    const check = await screen.findByRole("button", {
      name: "Check availability",
    });
    vi.useFakeTimers();
    fireEvent.click(check);
    expect(check).toBeDisabled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(check).toBeEnabled();
    expect(
      screen.getByText("Could not check availability. Please try again.")
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Generate AI summary" })
    ).not.toBeInTheDocument();
    expect(fetchMock.mock.calls[2][1].signal.aborted).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    fireEvent.click(check);
    expect(check).toBeDisabled();
    await act(async () => {
      stalled.resolve(
        await reply(200, { eligible: true, rateLimitReset: null })
      );
    });
    expect(check).toBeDisabled();
    expect(screen.getByText("Checking availability…")).toBeInTheDocument();
    expect(vi.getTimerCount()).toBe(1);

    await act(async () => {
      retry.resolve(await reply(200, { eligible: true, rateLimitReset: null }));
    });
    expect(
      screen.getByRole("button", { name: "Generate AI summary" })
    ).toBeEnabled();
    expect(vi.getTimerCount()).toBe(0);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("bounds a stalled response body in Strict Mode and preserves the saved summary", async () => {
    const reset = new Date(Date.now() + 86_400_000).toISOString();
    const stored = JSON.stringify({
      text: AI_SUMMARY_TEXT,
      rateLimitReset: reset,
    });
    window.localStorage.setItem(storedSummaryKey("alice"), stored);
    const body = deferredResponse();
    const response = await reply(200, {});
    const readBody = vi
      .spyOn(response, "json")
      .mockReturnValue(body.promise.then((result) => result.json()));

    renderWithIntl(
      <React.StrictMode>
        <WeeklySummaryCard />
      </React.StrictMode>
    );
    const check = await screen.findByRole("button", {
      name: "Check availability",
    });
    fetchMock.mockResolvedValueOnce(response);
    vi.useFakeTimers();
    await act(async () => {
      fireEvent.click(check);
    });
    expect(readBody).toHaveBeenCalledTimes(1);
    expect(vi.getTimerCount()).toBe(1);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(vi.getTimerCount()).toBe(0);
    expect(check).toBeEnabled();
    expect(
      screen.getByText("Could not check availability. Please try again.")
    ).toBeInTheDocument();
    expect(screen.getByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
    expect(window.localStorage.getItem(storedSummaryKey("alice"))).toBe(stored);

    // Record a newer blocked result, then let the old body deliver eligibility.
    fetchMock.mockImplementationOnce(() =>
      reply(200, { eligible: false, rateLimitReset: reset })
    );
    await act(async () => {
      fireEvent.click(check);
    });
    await act(async () => {
      body.resolve(await reply(200, { eligible: true, rateLimitReset: null }));
    });
    expect(check).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Generate AI summary" })
    ).not.toBeInTheDocument();
    expect(screen.getByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
  });

  it("keeps the successful summary and cooldown when the server is still blocked", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const reset = "2026-01-02T00:00:00.000Z";
    window.localStorage.setItem(
      storedSummaryKey("alice"),
      JSON.stringify({ text: AI_SUMMARY_TEXT, rateLimitReset: reset })
    );
    const stored = window.localStorage.getItem(storedSummaryKey("alice"));
    const checkResponse = deferredResponse();
    fetchMock
      .mockImplementationOnce(() => reply(200, mockSummaryData))
      .mockReturnValueOnce(checkResponse.promise);

    renderWithIntl(<WeeklySummaryCard />);
    const check = await screen.findByRole("button", {
      name: "Check availability",
    });
    vi.useFakeTimers();
    fireEvent.click(check);
    fireEvent.click(check);
    expect(check).toBeDisabled();
    expect(screen.getByText("Checking availability…")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await act(async () => {
      checkResponse.resolve(
        await reply(200, { eligible: false, rateLimitReset: reset })
      );
    });
    expect(check).toBeEnabled();
    expect(vi.getTimerCount()).toBe(0);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_000);
    });
    expect(
      screen.queryByText("Could not check availability. Please try again.")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Generate AI summary" })
    ).not.toBeInTheDocument();
    expect(screen.getByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
    expect(window.localStorage.getItem(storedSummaryKey("alice"))).toBe(stored);
  });

  it.each(["network", "unauthorized", "database", "invalid"])(
    "preserves the cooldown after a %s availability failure",
    async (failure) => {
      const reset = new Date(Date.now() + 86_400_000).toISOString();
      fetchMock
        .mockImplementationOnce(() => reply(200, mockSummaryData))
        .mockImplementationOnce(() => reply(429, { rateLimitReset: reset }))
        .mockImplementationOnce(() => {
          if (failure === "network")
            return Promise.reject(new Error("offline"));
          if (failure === "invalid") return reply(200, { eligible: true });
          return reply(failure === "unauthorized" ? 401 : 500, {
            eligible: true,
            rateLimitReset: null,
          });
        });

      renderWithIntl(<WeeklySummaryCard />);
      fireEvent.click(
        await screen.findByRole("button", { name: "Generate AI summary" })
      );
      const check = await screen.findByRole("button", {
        name: "Check availability",
      });
      vi.useFakeTimers();
      await act(async () => {
        fireEvent.click(check);
      });
      expect(
        screen.getByText("Could not check availability. Please try again.")
      ).toBeInTheDocument();
      expect(vi.getTimerCount()).toBe(0);
      expect(
        screen.getByRole("button", { name: "Check availability" })
      ).toBeEnabled();
      expect(
        screen.queryByRole("button", { name: "Generate AI summary" })
      ).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledTimes(3);
    }
  );

  it("ignores an older availability response after a newer generation creates a cooldown", async () => {
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const checkResponse = deferredResponse();
    fetchMock
      .mockImplementationOnce(() => reply(200, mockSummaryData))
      .mockImplementationOnce(() =>
        reply(429, { rateLimitReset: "2026-01-01T00:01:00.000Z" })
      )
      .mockReturnValueOnce(checkResponse.promise)
      .mockImplementationOnce(() =>
        reply(200, {
          summary: AI_SUMMARY_TEXT,
          rateLimitReset: "2026-01-02T00:01:00.000Z",
        })
      );

    const view = renderWithIntl(<WeeklySummaryCard />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Generate AI summary" })
    );
    const check = await screen.findByRole("button", {
      name: "Check availability",
    });
    vi.useFakeTimers();
    const scheduleDeadline = vi.spyOn(globalThis, "setTimeout");
    const clearDeadline = vi.spyOn(globalThis, "clearTimeout");
    fireEvent.click(check);
    const deadlineIndex = scheduleDeadline.mock.calls.findIndex(
      ([, delay]) => delay === 10_000
    );
    expect(deadlineIndex).toBeGreaterThanOrEqual(0);
    const deadline = scheduleDeadline.mock.results[deadlineIndex].value;
    vi.setSystemTime(new Date("2026-01-01T00:01:00.000Z"));
    view.rerender(<WeeklySummaryCard />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Generate AI summary" })
      );
    });
    expect(clearDeadline).toHaveBeenCalledWith(deadline);
    expect(fetchMock.mock.calls[2][1].signal.aborted).toBe(true);
    scheduleDeadline.mockRestore();
    clearDeadline.mockRestore();
    expect(screen.getByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
    await act(async () => {
      checkResponse.resolve(
        await reply(200, { eligible: true, rateLimitReset: null })
      );
    });
    expect(
      screen.getByRole("button", { name: "Check availability" })
    ).toBeEnabled();
    expect(
      screen.queryByRole("button", { name: "Generate AI summary" })
    ).not.toBeInTheDocument();
  });

  it.each(["session", "linked account", "unmount"])(
    "invalidates checks on %s changes",
    async (reason) => {
      const reset = new Date(Date.now() + 86_400_000).toISOString();
      const checkResponse = deferredResponse();
      fetchMock
        .mockImplementationOnce(() => reply(200, mockSummaryData))
        .mockImplementationOnce(() => reply(429, { rateLimitReset: reset }))
        .mockReturnValueOnce(checkResponse.promise);
      const card = (account: string | null) => (
        <AccountContext.Provider
          value={{ selectedAccount: account, setSelectedAccount: vi.fn() }}
        >
          <WeeklySummaryCard />
        </AccountContext.Provider>
      );
      const view = renderWithIntl(card(null));
      fireEvent.click(
        await screen.findByRole("button", { name: "Generate AI summary" })
      );
      const check = await screen.findByRole("button", {
        name: "Check availability",
      });
      vi.useFakeTimers();
      fireEvent.click(check);
      expect(vi.getTimerCount()).toBe(1);
      const signal = fetchMock.mock.calls[2][1].signal as AbortSignal;

      if (reason === "session") {
        sessionMock.githubLogin = "bob";
        view.rerender(card(null));
      } else if (reason === "linked account") {
        view.rerender(card("linked"));
        view.rerender(card(null));
      } else {
        view.unmount();
      }
      expect(signal.aborted).toBe(true);
      expect(vi.getTimerCount()).toBe(0);
      await act(async () => {
        checkResponse.resolve(
          await reply(200, { eligible: true, rateLimitReset: null })
        );
      });
      if (reason !== "unmount") {
        expect(
          screen.getByRole("button", { name: "Check availability" })
        ).toBeEnabled();
        expect(
          screen.queryByRole("button", { name: "Generate AI summary" })
        ).not.toBeInTheDocument();
      }
    }
  );

  it("offers an explicit retry when a denied claim has already released", async () => {
    fetchMock
      .mockImplementationOnce(() => reply(200, mockSummaryData))
      .mockImplementationOnce(() =>
        reply(409, { code: "WEEKLY_SUMMARY_CLAIM_CHANGED" })
      );
    renderWithIntl(<WeeklySummaryCard />);
    fireEvent.click(
      await screen.findByRole("button", { name: "Generate AI summary" })
    );
    expect(
      await screen.findByText(
        "Availability changed while requesting a summary. Please try again."
      )
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Generate AI summary" })
    ).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("handles HTTP 429 rate limit response with reset timer message", async () => {
    const futureReset = new Date(Date.now() + 3_600_000 * 2).toISOString();
    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          return reply(200, mockSummaryData);
        }
        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return reply(429, { rateLimitReset: futureReset });
        }
        return reply(404, {});
      }
    );

    renderWithIntl(<WeeklySummaryCard />);

    const generateBtn = await screen.findByRole("button", {
      name: "Generate AI summary",
    });
    fireEvent.click(generateBtn);

    expect(
      await screen.findByText(
        /AI summary generation is unavailable\. Try again in/i
      )
    ).toBeInTheDocument();
  });

  it("handles AI generation network rejection", async () => {
    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          return reply(200, mockSummaryData);
        }
        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return Promise.reject(new Error("Network disconnect"));
        }
        return reply(404, {});
      }
    );

    renderWithIntl(<WeeklySummaryCard />);

    const generateBtn = await screen.findByRole("button", {
      name: "Generate AI summary",
    });
    fireEvent.click(generateBtn);

    expect(
      await screen.findByText(
        "Could not reach the summary service. Please try again."
      )
    ).toBeInTheDocument();
  });

  it("copies AI summary to clipboard when copy button is clicked", async () => {
    const writeTextMock = vi.fn().mockResolvedValue(undefined);
    Object.assign(navigator, {
      clipboard: {
        writeText: writeTextMock,
      },
    });

    renderWithIntl(<WeeklySummaryCard />);

    const generateBtn = await screen.findByRole("button", {
      name: "Generate AI summary",
    });
    fireEvent.click(generateBtn);

    const copyBtn = await screen.findByRole("button", {
      name: "Copy AI summary to clipboard",
    });
    fireEvent.click(copyBtn);

    await waitFor(() => {
      expect(writeTextMock).toHaveBeenCalledWith(
        "Solid weekly velocity with 14 commits and 5 merged PRs."
      );
    });
  });

  it("triggers report download with weekly-summary-report.txt filename", async () => {
    const createObjectURLMock = vi
      .spyOn(URL, "createObjectURL")
      .mockReturnValue("blob:mock-url");
    const revokeObjectURLMock = vi
      .spyOn(URL, "revokeObjectURL")
      .mockReturnValue();
    const clickSpy = vi
      .spyOn(HTMLAnchorElement.prototype, "click")
      .mockImplementation(() => {});

    renderWithIntl(<WeeklySummaryCard />);

    const downloadBtn = await screen.findByRole("button", {
      name: "Download weekly report",
    });
    fireEvent.click(downloadBtn);

    expect(createObjectURLMock).toHaveBeenCalled();
    expect(clickSpy).toHaveBeenCalled();
    expect(revokeObjectURLMock).toHaveBeenCalledWith("blob:mock-url");

    createObjectURLMock.mockRestore();
    revokeObjectURLMock.mockRestore();
    clickSpy.mockRestore();
  });

  it("collapses and expands summary content when toggle button is clicked", async () => {
    renderWithIntl(<WeeklySummaryCard />);

    await screen.findByText("Commits");

    const collapseBtn = screen.getByRole("button", {
      name: "Collapse weekly summary",
    });
    expect(collapseBtn).toHaveAttribute("aria-expanded", "true");

    fireEvent.click(collapseBtn);

    expect(screen.queryByText("Commits")).not.toBeInTheDocument();
    const expandBtn = screen.getByRole("button", {
      name: "Expand weekly summary",
    });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(expandBtn);
    expect(await screen.findByText("Commits")).toBeInTheDocument();
  });

  it("handles token_expired error by presenting reconnect action", async () => {
    fetchMock.mockReturnValue(reply(200, { error: "token_expired" }));

    renderWithIntl(<WeeklySummaryCard />);

    const reconnectBtn = await screen.findByRole("button", {
      name: "Reconnect GitHub",
    });
    expect(
      screen.getByText(
        "Your GitHub connection is no longer valid. Reconnect your GitHub account to continue syncing data."
      )
    ).toBeInTheDocument();

    fireEvent.click(reconnectBtn);

    await waitFor(() => {
      expect(signOut).toHaveBeenCalledWith({ redirect: false });
    });
    await waitFor(() => {
      expect(signIn).toHaveBeenCalledWith("github", {
        callbackUrl: "/dashboard",
      });
    });
  });

  describe("AI summary after a reload", () => {
    const aiPosts = () =>
      fetchMock.mock.calls.filter(
        ([url, init]) =>
          typeof url === "string" &&
          url.includes("/api/ai/weekly-summary") &&
          init?.method === "POST"
      );

    it("keeps the generated summary when the card is mounted again", async () => {
      const rateLimitReset = new Date(
        Date.now() + 24 * 3_600_000
      ).toISOString();
      fetchMock.mockImplementation(
        (input: RequestInfo | URL, init?: RequestInit) => {
          const url = typeof input === "string" ? input : input.toString();
          const method = init?.method ?? "GET";
          if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
            return reply(200, mockSummaryData);
          }
          if (url.includes("/api/ai/weekly-summary") && method === "POST") {
            return reply(200, { summary: AI_SUMMARY_TEXT, rateLimitReset });
          }
          return reply(404, {});
        }
      );

      const first = renderWithIntl(<WeeklySummaryCard />);
      fireEvent.click(
        await screen.findByRole("button", { name: "Generate AI summary" })
      );
      expect(await screen.findByText(AI_SUMMARY_TEXT)).toBeInTheDocument();

      // A reload: the component state is gone, the server would answer 429.
      first.unmount();
      renderWithIntl(<WeeklySummaryCard />);

      expect(await screen.findByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Generate AI summary" })
      ).not.toBeInTheDocument();
      expect(aiPosts()).toHaveLength(1);
    });

    it("drops a stored summary once a new one can be generated", async () => {
      window.localStorage.setItem(
        storedSummaryKey("alice"),
        JSON.stringify({
          text: AI_SUMMARY_TEXT,
          rateLimitReset: new Date(Date.now() - 60_000).toISOString(),
        })
      );

      renderWithIntl(<WeeklySummaryCard />);

      expect(
        await screen.findByRole("button", { name: "Generate AI summary" })
      ).toBeInTheDocument();
      expect(screen.queryByText(AI_SUMMARY_TEXT)).not.toBeInTheDocument();
      expect(window.localStorage.getItem(storedSummaryKey("alice"))).toBeNull();
    });

    it("does not show a summary stored for another account", async () => {
      window.localStorage.setItem(
        storedSummaryKey("alice"),
        JSON.stringify({
          text: AI_SUMMARY_TEXT,
          rateLimitReset: new Date(Date.now() + 3_600_000).toISOString(),
        })
      );
      sessionMock.githubLogin = "bob";

      renderWithIntl(<WeeklySummaryCard />);

      expect(
        await screen.findByRole("button", { name: "Generate AI summary" })
      ).toBeInTheDocument();
      expect(screen.queryByText(AI_SUMMARY_TEXT)).not.toBeInTheDocument();
    });
  });
});
