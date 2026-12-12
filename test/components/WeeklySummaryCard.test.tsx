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
import es from "../../messages/es.json";
import WeeklySummaryCard from "@/components/WeeklySummaryCard";
import { AccountProvider, useAccount } from "@/components/AccountContext";
import { signIn, signOut } from "next-auth/react";

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      {ui}
    </NextIntlClientProvider>
  );
}
function TestAccountSwitcher() {
  const { setSelectedAccount } = useAccount();

  return (
    <button type="button" onClick={() => setSelectedAccount("123456")}>
      Switch to linked account
    </button>
  );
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
  daysIntoWeek: 3,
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
    // An AI summary of undercounted totals would also use up the daily slot
    expect(
      screen.queryByRole("button", { name: "Generate AI summary" })
    ).not.toBeInTheDocument();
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
    expect(payload.daysIntoWeek).toBe(3);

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
        /Summary already generated today\. Next available in/i
      )
    ).toBeInTheDocument();
  });

  it("shows the server's message when the shared hourly AI quota answers 429", async () => {
    // checkAiQuota's 429 carries Retry-After but no rateLimitReset: the 24h
    // window was given back, so no summary was generated today.
    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          return reply(200, mockSummaryData);
        }
        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return reply(429, {
            error: "AI usage limit reached. Please try again later.",
          });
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
      await screen.findByText("AI usage limit reached. Please try again later.")
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/Summary already generated today/i)
    ).not.toBeInTheDocument();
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

  it("reports a failed generation when the error page is not JSON", async () => {
    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();
        const method = init?.method ?? "GET";
        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          return reply(200, mockSummaryData);
        }
        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return Promise.resolve(
            new Response("<html>Gateway Timeout</html>", {
              status: 504,
              headers: { "content-type": "text/html" },
            })
          );
        }
        return reply(404, {});
      }
    );

    renderWithIntl(<WeeklySummaryCard />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Generate AI summary" })
    );

    expect(
      await screen.findByText("Failed to generate summary")
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Could not reach the summary service. Please try again."
      )
    ).not.toBeInTheDocument();
  });

  it("shows the AI error fallbacks in the user's language", async () => {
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

    render(
      <NextIntlClientProvider locale="es" messages={es}>
        <WeeklySummaryCard />
      </NextIntlClientProvider>
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: es.activity.weeklySummary.generateAria,
      })
    );

    expect(
      await screen.findByText(es.activity.weeklySummary.serviceUnreachable)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(
        "Could not reach the summary service. Please try again."
      )
    ).not.toBeInTheDocument();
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

  it("does not show a previous account's AI summary after switching accounts", async () => {
    const linkedAccountMetrics = {
      ...mockSummaryData,
      commits: {
        current: 27,
        previous: 20,
        delta: 7,
        trend: "up" as const,
      },
      topRepo: "linked/another-repo",
    };

    const rateLimitReset = new Date(Date.now() + 3_600_000).toISOString();

    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === "string" ? input : input.toString();

        const method = init?.method ?? "GET";

        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          const params = new URL(url, "http://localhost").searchParams;

          return reply(
            200,
            params.get("accountId") === "123456"
              ? linkedAccountMetrics
              : mockSummaryData
          );
        }

        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return reply(200, {
            summary: AI_SUMMARY_TEXT,
            rateLimitReset,
          });
        }

        return reply(404, {});
      }
    );

    renderWithIntl(
      <AccountProvider>
        <TestAccountSwitcher />
        <WeeklySummaryCard />
      </AccountProvider>
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Generate AI summary",
      })
    );

    expect(await screen.findByText(AI_SUMMARY_TEXT)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Switch to linked account",
      })
    );

    expect(await screen.findByText("another-repo")).toBeInTheDocument();

    expect(screen.queryByText(AI_SUMMARY_TEXT)).not.toBeInTheDocument();

    expect(
      screen.getByText(/Summary already generated today/i)
    ).toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: "Generate AI summary",
      })
    ).not.toBeInTheDocument();
  });

  it("does not display an AI response that resolves after switching accounts", async () => {
    const linkedAccountMetrics = {
      ...mockSummaryData,
      commits: {
        current: 27,
        previous: 20,
        delta: 7,
        trend: "up" as const,
      },
      topRepo: "linked/another-repo",
    };

    let resolveAi!: (response: Response) => void;

    const pendingAi = new Promise<Response>((resolve) => {
      resolveAi = resolve;
    });

    const rateLimitReset = new Date(Date.now() + 3_600_000).toISOString();

    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        const method = init?.method ?? "GET";

        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          const params = new URL(url, "http://localhost").searchParams;

          return reply(
            200,
            params.get("accountId") === "123456"
              ? linkedAccountMetrics
              : mockSummaryData
          );
        }

        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return pendingAi;
        }

        return reply(404, {});
      }
    );

    renderWithIntl(
      <AccountProvider>
        <TestAccountSwitcher />
        <WeeklySummaryCard />
      </AccountProvider>
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Generate AI summary",
      })
    );

    expect(await screen.findByText("Generating summary…")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Switch to linked account",
      })
    );

    expect(await screen.findByText("another-repo")).toBeInTheDocument();

    resolveAi(
      new Response(
        JSON.stringify({
          summary: AI_SUMMARY_TEXT,
          rateLimitReset,
        }),
        {
          status: 200,
          headers: {
            "content-type": "application/json",
          },
        }
      )
    );

    expect(
      await screen.findByText(/Summary already generated today/i)
    ).toBeInTheDocument();

    expect(screen.queryByText(AI_SUMMARY_TEXT)).not.toBeInTheDocument();

    expect(
      screen.queryByRole("button", {
        name: "Generate AI summary",
      })
    ).not.toBeInTheDocument();
  });
  it("ignores an outdated metrics response after switching accounts", async () => {
    const linkedAccountMetrics = {
      ...mockSummaryData,
      commits: {
        current: 27,
        previous: 20,
        delta: 7,
        trend: "up" as const,
      },
      topRepo: "linked/another-repo",
    };

    let resolveOriginalMetrics!: (response: Response) => void;

    const pendingOriginalMetrics = new Promise<Response>((resolve) => {
      resolveOriginalMetrics = resolve;
    });

    fetchMock.mockImplementation((input: RequestInfo | URL) => {
      const url = input.toString();

      if (url.includes("/api/metrics/weekly-summary")) {
        const params = new URL(url, "http://localhost").searchParams;

        if (params.get("accountId") === "123456") {
          return reply(200, linkedAccountMetrics);
        }

        return pendingOriginalMetrics;
      }

      return reply(404, {});
    });

    renderWithIntl(
      <AccountProvider>
        <TestAccountSwitcher />
        <WeeklySummaryCard />
      </AccountProvider>
    );

    expect(screen.getByText("Loading weekly summary")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Switch to linked account",
      })
    );

    expect(await screen.findByText("another-repo")).toBeInTheDocument();

    await act(async () => {
      resolveOriginalMetrics(
        new Response(JSON.stringify(mockSummaryData), {
          status: 200,
          headers: {
            "content-type": "application/json",
          },
        })
      );
    });

    expect(screen.queryByText("cool-repo")).not.toBeInTheDocument();

    expect(screen.getByText("another-repo")).toBeInTheDocument();
  });
  describe("AI report compatibility", () => {
    const linkedMetrics = {
      ...mockSummaryData,
      commits: { current: 27, previous: 20, delta: 7, trend: "up" as const },
      topRepo: "linked/another-repo",
    };

    function ScopeControls() {
      const { setSelectedAccount } = useAccount();
      return (
        <>
          <TestAccountSwitcher />
          <button type="button" onClick={() => setSelectedAccount(null)}>
            Switch to default account
          </button>
        </>
      );
    }

    function mountCard() {
      return renderWithIntl(
        <AccountProvider>
          <ScopeControls />
          <WeeklySummaryCard />
        </AccountProvider>
      );
    }

    function mockReports(defaultMetrics = mockSummaryData) {
      const rateLimitReset = new Date(Date.now() + 3_600_000).toISOString();
      fetchMock.mockImplementation(
        (input: RequestInfo | URL, init?: RequestInit) => {
          const url = input.toString();
          if (url.includes("/api/metrics/weekly-summary")) {
            const scope = new URL(url, "http://localhost").searchParams.get(
              "accountId"
            );
            return reply(
              200,
              scope === "123456" ? linkedMetrics : defaultMetrics
            );
          }
          if (
            url.includes("/api/ai/weekly-summary") &&
            init?.method === "POST"
          ) {
            return reply(200, { summary: AI_SUMMARY_TEXT, rateLimitReset });
          }
          return reply(404, {});
        }
      );
    }

    async function generate() {
      fireEvent.click(
        await screen.findByRole("button", { name: "Generate AI summary" })
      );
      expect(await screen.findByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
    }

    async function switchToLinked() {
      fireEvent.click(
        screen.getByRole("button", { name: "Switch to linked account" })
      );
      expect(await screen.findByText("another-repo")).toBeInTheDocument();
    }

    function expectHiddenWithCooldown() {
      expect(screen.queryByText(AI_SUMMARY_TEXT)).not.toBeInTheDocument();
      expect(
        screen.getByText(/Summary already generated today/i)
      ).toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: "Generate AI summary" })
      ).not.toBeInTheDocument();
    }

    it("restores compatible AI text when switching back", async () => {
      mockReports();
      mountCard();
      await generate();
      await switchToLinked();
      expectHiddenWithCooldown();
      fireEvent.click(
        screen.getByRole("button", { name: "Switch to default account" })
      );
      expect(await screen.findByText("cool-repo")).toBeInTheDocument();
      expect(await screen.findByText(AI_SUMMARY_TEXT)).toBeInTheDocument();
      expect(
        fetchMock.mock.calls.filter(([, init]) => init?.method === "POST")
      ).toHaveLength(1);
    });

    it("hides a linked account summary after remounting on the default account", async () => {
      mockReports();
      const first = mountCard();
      await switchToLinked();
      await generate();
      first.unmount();
      mountCard();
      expect(await screen.findByText("cool-repo")).toBeInTheDocument();
      expectHiddenWithCooldown();
    });

    it("hides stored AI text when the metrics change for the same account", async () => {
      mockReports();
      const first = mountCard();
      await generate();
      first.unmount();
      mockReports({ ...mockSummaryData, streak: 6 });
      mountCard();
      expect(await screen.findByText("6 day streak")).toBeInTheDocument();
      expectHiddenWithCooldown();
    });

    it("exports only compatible AI text with the selected account metrics", async () => {
      mockReports();
      const createUrl = vi
        .spyOn(URL, "createObjectURL")
        .mockReturnValue("blob:mock-url");
      const revokeUrl = vi.spyOn(URL, "revokeObjectURL").mockReturnValue();
      const click = vi
        .spyOn(HTMLAnchorElement.prototype, "click")
        .mockImplementation(() => {});
      try {
        mountCard();
        await generate();
        fireEvent.click(
          screen.getByRole("button", { name: "Download weekly report" })
        );
        const original = await (createUrl.mock.calls[0][0] as Blob).text();
        expect(original).toContain(AI_SUMMARY_TEXT);
        await switchToLinked();
        fireEvent.click(
          screen.getByRole("button", { name: "Download weekly report" })
        );
        const linked = await (createUrl.mock.calls[1][0] as Blob).text();
        expect(linked).toContain("linked/another-repo");
        expect(linked).toContain("Commits This Week   : 27");
        expect(linked).not.toContain(AI_SUMMARY_TEXT);
        expect(linked).not.toContain("AI Summary");
      } finally {
        createUrl.mockRestore();
        revokeUrl.mockRestore();
        click.mockRestore();
      }
    });

    it("does not offer a copy action for incompatible AI text", async () => {
      mockReports();
      mountCard();
      await generate();
      expect(
        screen.getByRole("button", { name: "Copy AI summary to clipboard" })
      ).toBeInTheDocument();
      await switchToLinked();
      expect(
        screen.queryByRole("button", { name: "Copy AI summary to clipboard" })
      ).not.toBeInTheDocument();
    });

    it("preserves a legacy cooldown without showing unverified AI text", async () => {
      mockReports();
      window.localStorage.setItem(
        storedSummaryKey("alice"),
        JSON.stringify({
          text: AI_SUMMARY_TEXT,
          rateLimitReset: new Date(Date.now() + 3_600_000).toISOString(),
        })
      );
      mountCard();
      expect(await screen.findByText("cool-repo")).toBeInTheDocument();
      expectHiddenWithCooldown();
    });
  });

  it("does not display a delayed AI error after switching accounts", async () => {
    let resolveAi!: (response: Response) => void;

    const pendingAi = new Promise<Response>((resolve) => {
      resolveAi = resolve;
    });

    fetchMock.mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = input.toString();
        const method = init?.method ?? "GET";

        if (url.includes("/api/metrics/weekly-summary") && method === "GET") {
          const params = new URL(url, "http://localhost").searchParams;

          return reply(
            200,
            params.get("accountId") === "123456"
              ? {
                  ...mockSummaryData,
                  topRepo: "linked/another-repo",
                }
              : mockSummaryData
          );
        }

        if (url.includes("/api/ai/weekly-summary") && method === "POST") {
          return pendingAi;
        }

        return reply(404, {});
      }
    );

    renderWithIntl(
      <AccountProvider>
        <TestAccountSwitcher />
        <WeeklySummaryCard />
      </AccountProvider>
    );

    fireEvent.click(
      await screen.findByRole("button", {
        name: "Generate AI summary",
      })
    );

    expect(await screen.findByText("Generating summary…")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Switch to linked account",
      })
    );

    expect(await screen.findByText("another-repo")).toBeInTheDocument();

    await act(async () => {
      resolveAi(
        new Response(
          JSON.stringify({
            error: "AI model unavailable",
          }),
          {
            status: 500,
            headers: {
              "content-type": "application/json",
            },
          }
        )
      );
    });

    expect(screen.queryByText("AI model unavailable")).not.toBeInTheDocument();

    expect(screen.queryByText("Generating summary…")).not.toBeInTheDocument();

    expect(
      screen.getByRole("button", {
        name: "Generate AI summary",
      })
    ).toBeInTheDocument();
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
