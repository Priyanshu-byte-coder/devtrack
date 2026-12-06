import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import ConsistencyScoreWidget from "@/components/ConsistencyScoreWidget";
import { AccountContext } from "@/components/AccountContext";

vi.mock("recharts", async () => {
  const actual = await vi.importActual<typeof import("recharts")>("recharts");
  return {
    ...actual,
    ResponsiveContainer: ({ children }: { children: React.ReactNode }) => (
      <div style={{ width: 400, height: 200 }}>{children}</div>
    ),
  };
});

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

const sampleScore = {
  score: 84,
  grade: "A" as const,
  weeklyConsistency: 88,
  streakScore: 80,
  longestGapDays: 2,
  recentActivityRatio: 86,
  weeklyBreakdown: [
    { weekLabel: "W1", activeDays: 5, commits: 12 },
    { weekLabel: "W2", activeDays: 6, commits: 15 },
  ],
  isRecentlyActive: true,
};

function renderWidget(selectedAccount: string | null = null) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <AccountContext.Provider
        value={{ selectedAccount, setSelectedAccount: vi.fn() }}
      >
        <ConsistencyScoreWidget />
      </AccountContext.Provider>
    </NextIntlClientProvider>
  );
}

describe("ConsistencyScoreWidget", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => reply(200, sampleScore));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows loading skeleton initially and renders score and grade on success", async () => {
    let resolveFetch!: (res: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    renderWidget();

    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(fetchMock).toHaveBeenCalledWith("/api/metrics/consistency-score");

    resolveFetch(
      new Response(JSON.stringify(sampleScore), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    await waitFor(() => {
      expect(screen.getByText("84")).toBeInTheDocument();
    });
    expect(screen.getByText("/ 100")).toBeInTheDocument();
    expect(screen.getByText("88%")).toBeInTheDocument();
  });

  it("forwards selectedAccount as accountId query parameter", async () => {
    renderWidget("acc-42");

    await waitFor(() => {
      expect(screen.getByText("84")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/metrics/consistency-score?accountId=acc-42"
    );
  });

  it("renders error state and retries on button click", async () => {
    fetchMock
      .mockImplementationOnce(() => reply(500, { error: "Failed" }))
      .mockImplementationOnce(() => reply(200, sampleScore));

    renderWidget();

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /try again/i })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /try again/i }));

    await waitFor(() => {
      expect(screen.getByText("84")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
