// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AIMentorWidget } from "@/components/AIMentorWidget";
import { AccountContext } from "@/components/AccountContext";
import React from "react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const IntlProvider = NextIntlClientProvider as React.ComponentType<{
  locale: string;
  messages: typeof messages;
  timeZone?: string;
  children?: React.ReactNode;
}>;

function mentorElement(selectedAccount: string | null = null) {
  return React.createElement(
    AccountContext.Provider,
    { value: { selectedAccount, setSelectedAccount: vi.fn() } },
    React.createElement(
      IntlProvider,
      {
        locale: "en",
        messages,
        timeZone: "UTC",
      },
      React.createElement(AIMentorWidget)
    )
  );
}

function renderMentor(selectedAccount: string | null = null) {
  return render(mentorElement(selectedAccount));
}

// The widget sends the browser's time zone with every request (#4901).
const timeZoneParam = new URLSearchParams({
  timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
}).toString();

function mentorUrl(accountId?: string) {
  const account = accountId
    ? `&accountId=${encodeURIComponent(accountId)}`
    : "";
  return `/api/ai-insights?type=weekly_summary${account}&${timeZoneParam}`;
}

const mockAIData = {
  data: {
    insights: [
      {
        id: "insight-1",
        type: "consistency",
        title: "High Consistency",
        description: "You coded 5 days in a row!",
        severity: "positive",
      },
    ],
    trend: { direction: "up", percentage: 25 },
    aiSummary:
      "<h3>Weekly Focus</h3><p>Keep up the <strong>great work</strong> in <code>devtrack</code>!</p>",
    generatedAt: "2026-06-01T07:00:00.000Z",
  },
};

describe("AIMentorWidget Component", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(mockAIData),
        } as Response)
      )
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.clearAllMocks();
  });

  it("renders loader initially and then renders insights and trend data", async () => {
    renderMentor();

    // Loader status should exist initially
    expect(screen.getByRole("status")).toBeInTheDocument();

    await waitFor(() => {
      // Heading AI Mentor
      expect(screen.getByText("AI Mentor")).toBeInTheDocument();
      // Trend text
      expect(screen.getByText(/↑/i)).toBeInTheDocument();
      expect(screen.getByText(/25%/i)).toBeInTheDocument();
      // Insight card
      expect(screen.getByText("High Consistency")).toBeInTheDocument();
      expect(
        screen.getByText("You coded 5 days in a row!")
      ).toBeInTheDocument();
    });
  });

  it("shows 'new' instead of 0% when activity starts from zero", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: () =>
          Promise.resolve({
            data: {
              ...mockAIData.data,
              trend: { direction: "up", percentage: 0, fromZero: true },
            },
          }),
      } as Response)
    );
    renderMentor();

    await waitFor(() => {
      expect(
        screen.getByText(/no commits in prior period/i)
      ).toBeInTheDocument();
    });
    expect(screen.queryByText(/0%/)).not.toBeInTheDocument();
  });

  it.each(["up", "down"] as const)(
    "shows 'no change' instead of an arrow when a non-empty '%s' trend rounds to 0",
    async (direction) => {
      // Both periods have commits (noData unset), but the change rounds to
      // 0%: e.g. 100 vs 100 comes back "up", 200 vs 199 comes back "down".
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve({
              data: {
                ...mockAIData.data,
                trend: { direction, percentage: 0 },
              },
            }),
        } as Response)
      );
      renderMentor();

      const change = await screen.findByText("no change");
      expect(change).not.toHaveClass("text-[var(--success)]");
      expect(change).not.toHaveClass("text-[var(--destructive)]");
      expect(screen.getByText(/vs prior period/)).toBeInTheDocument();
      expect(screen.queryByText(/[↑↓]/)).not.toBeInTheDocument();
      expect(screen.queryByText(/0%/)).not.toBeInTheDocument();
    }
  );

  it("renders safe HTML formatting post-sanitization", async () => {
    renderMentor();

    await waitFor(() => {
      // 1. Check for header element <h3>
      const heading = screen.getByRole("heading", { level: 3 });
      expect(heading).toBeInTheDocument();
      expect(heading.textContent).toBe("Weekly Focus");

      // 2. Check for strong element
      const strongElement = screen.getByText("great work");
      expect(strongElement.tagName).toBe("STRONG");

      // 3. Check for code element
      const codeElement = screen.getByText("devtrack");
      expect(codeElement.tagName).toBe("CODE");
    });
  });

  it("sanitizes and strips malicious script tags and event handlers from HTML", async () => {
    const maliciousData = {
      data: {
        ...mockAIData.data,
        aiSummary: `<h3>Safe Advice</h3><script>alert('malicious script')</script><img src="x" onerror="alert('onerror attack')" /><strong onclick="alert('click attack')">Safe text inside strong</strong>`,
      },
    };

    vi.mocked(global.fetch).mockImplementationOnce(() =>
      Promise.resolve({
        ok: true,
        status: 200,
        json: () => Promise.resolve(maliciousData),
      } as Response)
    );

    renderMentor();

    await waitFor(() => {
      // The safe elements should still be rendered correctly
      expect(screen.getByRole("heading", { level: 3 }).textContent).toBe(
        "Safe Advice"
      );
      expect(screen.getByText("Safe text inside strong")).toBeInTheDocument();

      // The script tag should be stripped from the DOM
      const aiSummaryContainer = screen.getByText("Safe Advice").parentElement;
      expect(aiSummaryContainer?.innerHTML).not.toContain("<script>");

      // The onerror and onclick attribute should be stripped
      const img = aiSummaryContainer?.querySelector("img");
      expect(img).toBeInTheDocument();
      expect(img?.getAttribute("onerror")).toBeNull();

      const strong = aiSummaryContainer?.querySelector("strong");
      expect(strong).toBeInTheDocument();
      expect(strong?.getAttribute("onclick")).toBeNull();
    });
  });

  it("toggles collapse and expand states correctly when clicking toggle button", async () => {
    renderMentor();

    await waitFor(() => {
      expect(screen.getByText("High Consistency")).toBeInTheDocument();
    });

    const toggleBtn = screen.getByLabelText("Collapse AI Mentor");
    expect(toggleBtn).toBeInTheDocument();

    // Click collapse
    fireEvent.click(toggleBtn);

    // After collapse, the summary and insights should be hidden from view
    await waitFor(() => {
      expect(screen.queryByText("High Consistency")).not.toBeInTheDocument();
      expect(screen.queryByText("Weekly Focus")).not.toBeInTheDocument();
    });

    // Button label should switch to Expand
    const expandBtn = screen.getByLabelText("Expand AI Mentor");
    expect(expandBtn).toBeInTheDocument();

    // Click expand
    fireEvent.click(expandBtn);

    // Insights should reappear
    await waitFor(() => {
      expect(screen.getByText("High Consistency")).toBeInTheDocument();
      expect(screen.getByText("Weekly Focus")).toBeInTheDocument();
    });
  });

  it("renders fallback error message when API call fails", async () => {
    vi.mocked(global.fetch).mockImplementationOnce(() =>
      Promise.reject(new Error("Network Error"))
    );

    renderMentor();

    await waitFor(() => {
      expect(
        screen.getByText(
          "AI insights are unavailable right now. Please try again later."
        )
      ).toBeInTheDocument();
    });
  });

  it("requests account-scoped insights when AccountContext selects an account or org", async () => {
    const { rerender } = renderMentor(null);

    await waitFor(() => {
      expect(screen.getByText("AI Mentor")).toBeInTheDocument();
    });
    expect(vi.mocked(global.fetch).mock.calls[0]?.[0]).toBe(mentorUrl());

    for (const account of ["linked-42", "combined", "org:100:acme-corp"]) {
      rerender(mentorElement(account));

      await waitFor(() => {
        const expected = mentorUrl(account);
        expect(
          vi.mocked(global.fetch).mock.calls.some(([url]) => url === expected)
        ).toBe(true);
      });
    }
  });

  it("ignores stale responses and errors after switching accounts rapidly", async () => {
    type DeferredResponse = {
      resolve: (value: Response) => void;
      reject: (reason?: unknown) => void;
    };
    const pending: Record<string, DeferredResponse> = {};

    const makeResponse = (summary: string) =>
      ({
        ok: true,
        status: 200,
        json: async () => ({
          data: {
            ...mockAIData.data,
            aiSummary: `<p>${summary}</p>`,
          },
        }),
      }) as Response;

    vi.mocked(global.fetch).mockImplementation((input) => {
      const url = String(input);
      return new Promise<Response>((resolve, reject) => {
        pending[url] = { resolve, reject };
      });
    });

    const { rerender } = renderMentor(null);
    rerender(mentorElement("linked-42"));
    rerender(mentorElement("org:100:acme"));

    pending[mentorUrl("org:100:acme")]?.resolve(
      makeResponse("Latest org insight wins")
    );

    await waitFor(() => {
      expect(screen.getByText("Latest org insight wins")).toBeInTheDocument();
    });

    // Stale responses/errors from earlier accounts settle late and must be ignored.
    pending[mentorUrl()]?.resolve(makeResponse("Stale primary data"));
    pending[mentorUrl("linked-42")]?.reject(new Error("Stale network error"));

    await waitFor(() => {
      expect(screen.getByText("Latest org insight wins")).toBeInTheDocument();
      expect(screen.queryByText("Stale primary data")).not.toBeInTheDocument();
      expect(
        screen.queryByText(
          "AI insights are unavailable right now. Please try again later."
        )
      ).not.toBeInTheDocument();
    });
  });

  it("clears previous account insights if the newly selected account fails to load", async () => {
    const { rerender } = renderMentor(null);

    await waitFor(() => {
      expect(screen.getByText("High Consistency")).toBeInTheDocument();
    });

    vi.mocked(global.fetch).mockImplementationOnce(() =>
      Promise.resolve({ ok: false, status: 503 } as Response)
    );

    rerender(mentorElement("linked-42"));

    await waitFor(() => {
      expect(
        screen.getByText(
          "AI insights are unavailable right now. Please try again later."
        )
      ).toBeInTheDocument();
      expect(screen.queryByText("High Consistency")).not.toBeInTheDocument();
    });
  });

  it("recovers from a failed insight request without reloading", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockRejectedValueOnce(new Error("Network Error"));
    renderMentor();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    await screen.findByText("High Consistency");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("offers retry again after a second failure", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockRejectedValueOnce(new Error("Network Error"));
    fetchMock.mockRejectedValueOnce(new Error("Network Error"));
    renderMentor();
    fireEvent.click(await screen.findByRole("button", { name: "Retry" }));
    expect(await screen.findByRole("button", { name: "Retry" })).toBeEnabled();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("blocks retries during a rate-limit cooldown", async () => {
    const fetchMock = vi.mocked(global.fetch);
    fetchMock.mockResolvedValueOnce(
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "60" },
      })
    );
    renderMentor();
    const retry = await screen.findByRole("button", {
      name: /Retry in [0-9]+s/,
    });
    expect(retry).toBeDisabled();
    fireEvent.click(retry);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
