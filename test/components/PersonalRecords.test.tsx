import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import PersonalRecords from "../../src/components/PersonalRecords";
import { syncDashboard } from "@/lib/dashboard-sync";

// Mock the context and canvas-confetti
vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: "test-account" }),
}));

const mockConfetti = vi.fn();
vi.mock("canvas-confetti", () => ({
  default: (...args: any[]) => mockConfetti(...args),
}));

/** The page around the component gives it its messages. */
const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    {children}
  </NextIntlClientProvider>
);

describe("PersonalRecords Confetti", () => {
  beforeEach(() => {
    sessionStorage.clear();
    mockConfetti.mockClear();

    // Mock global fetch
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/metrics/streak")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              longest: 5,
              current: 2,
              lastCommitDate: null,
              totalActiveDays: 10,
            }),
        });
      }
      if (url.includes("/api/metrics/contributions")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              days: 365,
              total: 100,
              data: { "2026-06-01": 10 },
            }),
        });
      }
      if (url.includes("/api/metrics/repos")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({
              repos: [
                { name: "owner/repo", commits: 20, url: "http://github" },
              ],
            }),
        });
      }
      return Promise.reject(new Error("Unknown URL"));
    }) as any;

    // Mock matchMedia for prefers-reduced-motion
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it("does not trigger confetti on the first session load", async () => {
    render(<PersonalRecords />, { wrapper });

    // Wait for the records to load by checking for a record label
    await waitFor(() => {
      expect(screen.getByText("Longest Streak")).toBeInTheDocument();
      // Check that sessionStorage is initialized with the records
      expect(
        sessionStorage.getItem("devtrack_records_test-account_longest_streak")
      ).toBe("5");
      expect(
        sessionStorage.getItem("devtrack_records_test-account_best_day")
      ).toBe("10");
    });

    // Confetti should not be called on the initial load of the session
    expect(mockConfetti).not.toHaveBeenCalled();
  });

  it("triggers confetti when a record improves during the session", async () => {
    // 1. Initialize the session storage with lower records
    sessionStorage.setItem("devtrack_records_test-account_longest_streak", "3");
    sessionStorage.setItem("devtrack_records_test-account_best_day", "8");

    render(<PersonalRecords />, { wrapper });

    await waitFor(() => {
      expect(screen.getByText("Longest Streak")).toBeInTheDocument();
      // Since 5 > 3 (longest streak) and 10 > 8 (best day), it should trigger confetti and update storage
      expect(
        sessionStorage.getItem("devtrack_records_test-account_longest_streak")
      ).toBe("5");
      expect(
        sessionStorage.getItem("devtrack_records_test-account_best_day")
      ).toBe("10");
      expect(mockConfetti).toHaveBeenCalledTimes(1);
    });
  });

  it("does not trigger confetti if records are equal or lower", async () => {
    // 1. Initialize the session storage with equal or higher records
    sessionStorage.setItem("devtrack_records_test-account_longest_streak", "5");
    sessionStorage.setItem("devtrack_records_test-account_best_day", "12");

    render(<PersonalRecords />, { wrapper });

    await waitFor(() => {
      expect(screen.getByText("Longest Streak")).toBeInTheDocument();
      // Should sync the lower best_day to sessionStorage without triggering confetti
      expect(
        sessionStorage.getItem("devtrack_records_test-account_best_day")
      ).toBe("10");
      expect(mockConfetti).not.toHaveBeenCalled();
    });
  });

  it("respects prefers-reduced-motion media query", async () => {
    // 1. Set prefers-reduced-motion to true
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: query === "(prefers-reduced-motion: reduce)",
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }));

    // 2. Set lower records to try to trigger confetti
    sessionStorage.setItem("devtrack_records_test-account_longest_streak", "3");

    render(<PersonalRecords />, { wrapper });

    await waitFor(() => {
      expect(screen.getByText("Longest Streak")).toBeInTheDocument();
      // Storage is updated
      expect(
        sessionStorage.getItem("devtrack_records_test-account_longest_streak")
      ).toBe("5");
      // Confetti is suppressed due to prefers-reduced-motion
      expect(mockConfetti).not.toHaveBeenCalled();
    });
  });

  it("speaks the reader's language, dates included", async () => {
    render(
      <NextIntlClientProvider locale="es" messages={es} timeZone="UTC">
        <PersonalRecords />
      </NextIntlClientProvider>
    );

    await waitFor(() => {
      expect(screen.getByText("commits, 1 jun 2026")).toBeInTheDocument();
    });
    expect(screen.getByText("Racha más larga")).toBeInTheDocument();
    expect(screen.queryByText("Longest Streak")).not.toBeInTheDocument();
  });

  type Source = "streak" | "contributions" | "repos";
  const prefix = "devtrack_records_test-account_";

  function mockHistory() {
    const values = {
      streak: {
        longest: 12,
        complete: true,
        partialReason: undefined as string | undefined,
      },
      contributions: {
        days: 365,
        total: 12,
        data: { "2026-06-01": 12 },
        complete: true,
        partialReason: undefined as string | undefined,
      },
      repos: {
        repos: [
          {
            name: "owner/repo",
            commits: 12,
            url: "https://github.com/owner/repo",
          },
        ],
        complete: true,
        partialReason: undefined as string | undefined,
      },
    };

    vi.mocked(fetch).mockImplementation(async (input) => {
      const source = /\/api\/metrics\/(streak|contributions|repos)\b/.exec(
        String(input)
      )?.[1] as Source | undefined;
      if (!source) throw new Error("Unknown URL");
      return Response.json(values[source]);
    });
    return values;
  }

  async function refreshRecords() {
    await act(async () => {
      await syncDashboard();
    });
    await screen.findByText("Best Day");
  }

  function recordCard(label: string) {
    const card = screen.getByText(label).closest("li");
    if (!(card instanceof HTMLElement)) throw new Error("Record card missing");
    return within(card);
  }

  it("preserves verified contribution baselines through partial history and does not celebrate recovery", async () => {
    const values = mockHistory();
    render(<PersonalRecords />, { wrapper });
    await waitFor(() =>
      expect(sessionStorage.getItem(prefix + "best_day")).toBe("12")
    );

    values.contributions.complete = false;
    values.contributions.partialReason = "Incomplete commit history";
    values.contributions.data["2026-06-01"] = 3;
    await refreshRecords();

    for (const key of ["best_day", "best_week", "best_month"]) {
      expect(sessionStorage.getItem(prefix + key)).toBe("12");
    }
    for (const label of ["Best Day", "Best Week", "Most Active Month"]) {
      expect(recordCard(label).getByText("Partial data")).toBeInTheDocument();
      expect(recordCard(label).getByText("3")).toBeInTheDocument();
    }
    expect(recordCard("Longest Streak").queryByText("Partial data")).toBeNull();
    expect(recordCard("Busiest Repo").queryByText("Partial data")).toBeNull();

    values.contributions.complete = true;
    values.contributions.data["2026-06-01"] = 12;
    await refreshRecords();
    await act(async () => {
      await import("canvas-confetti");
    });
    expect(mockConfetti).not.toHaveBeenCalled();
    expect(screen.queryByText("Partial data")).toBeNull();

    // A genuinely new verified best must still celebrate.
    values.contributions.data["2026-06-01"] = 13;
    await refreshRecords();
    await waitFor(() => expect(mockConfetti).toHaveBeenCalledTimes(1));
  });

  it("leaves partial streak and repo records uninitialized while verified contribution records work", async () => {
    const values = mockHistory();
    values.streak.complete = false;
    values.repos.complete = false;
    render(<PersonalRecords />, { wrapper });

    await waitFor(() =>
      expect(sessionStorage.getItem(prefix + "best_day")).toBe("12")
    );
    expect(sessionStorage.getItem(prefix + "longest_streak")).toBeNull();
    expect(sessionStorage.getItem(prefix + "busiest_repo")).toBeNull();
    expect(
      recordCard("Longest Streak").getByText("Partial data")
    ).toBeInTheDocument();
    expect(
      recordCard("Busiest Repo").getByText("Partial data")
    ).toBeInTheDocument();
    expect(recordCard("Longest Streak").getByText("12")).toBeInTheDocument();
    expect(recordCard("Busiest Repo").getByText("12")).toBeInTheDocument();
    expect(recordCard("Busiest Repo").getByRole("link")).toHaveAttribute(
      "href",
      "https://github.com/owner/repo"
    );
    expect(recordCard("Best Day").queryByText("Partial data")).toBeNull();

    values.streak.complete = true;
    values.repos.complete = true;
    await refreshRecords();
    expect(sessionStorage.getItem(prefix + "longest_streak")).toBe("12");
    expect(sessionStorage.getItem(prefix + "busiest_repo")).toBe("12");
    await act(async () => {
      await import("canvas-confetti");
    });
    expect(mockConfetti).not.toHaveBeenCalled();
    expect(recordCard("Busiest Repo").getByRole("link")).toBeInTheDocument();
  });

  it("preserves verified streak and repo baselines while a complete contribution source improves", async () => {
    const values = mockHistory();
    render(<PersonalRecords />, { wrapper });
    await waitFor(() =>
      expect(sessionStorage.getItem(prefix + "best_day")).toBe("12")
    );

    values.streak.complete = false;
    values.streak.longest = 1;
    values.repos.complete = false;
    values.repos.repos[0].commits = 2;
    values.contributions.data["2026-06-01"] = 15;
    await refreshRecords();

    expect(sessionStorage.getItem(prefix + "longest_streak")).toBe("12");
    expect(sessionStorage.getItem(prefix + "busiest_repo")).toBe("12");
    expect(sessionStorage.getItem(prefix + "best_day")).toBe("15");
    expect(recordCard("Longest Streak").getByText("1")).toBeInTheDocument();
    expect(recordCard("Busiest Repo").getByText("2")).toBeInTheDocument();
    expect(
      recordCard("Longest Streak").getByText("Partial data")
    ).toBeInTheDocument();
    expect(
      recordCard("Busiest Repo").getByText("Partial data")
    ).toBeInTheDocument();
    await waitFor(() => expect(mockConfetti).toHaveBeenCalledTimes(1));
  });
  it("localizes the partial-data note and reason without exposing English server text", async () => {
    const values = mockHistory();
    values.contributions.complete = false;
    values.contributions.partialReason = "Incomplete commit history";
    render(
      <NextIntlClientProvider locale="es" messages={es} timeZone="UTC">
        <PersonalRecords />
      </NextIntlClientProvider>
    );

    await waitFor(() => {
      expect(
        recordCard("Mejor día").getByText("Datos parciales")
      ).toHaveAttribute(
        "title",
        "Historial parcial: Solo parte de tu historial de actividad está disponible."
      );
    });
    expect(recordCard("Mejor día").getByText("12")).toBeInTheDocument();
    expect(
      recordCard("Racha más larga").queryByText("Datos parciales")
    ).toBeNull();
    expect(sessionStorage.getItem(prefix + "best_day")).toBeNull();
  });
});
