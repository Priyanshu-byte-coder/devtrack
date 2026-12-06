import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import React from "react";
import ContributionGraph from "@/components/ContributionGraph";
import { get, set } from "idb-keyval";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";

// The .ts test file cannot use JSX, so the provider is built with
// createElement. The cast keeps children optional in the props type so
// they can be passed as an argument (passing children as a prop is
// rejected by both the provider's types and eslint).
const IntlProvider = NextIntlClientProvider as React.ComponentType<{
  locale: string;
  messages: typeof en;
  children?: React.ReactNode;
}>;

function renderWithIntl(ui: React.ReactElement) {
  return render(
    React.createElement(IntlProvider, { locale: "en", messages: en }, ui)
  );
}

// Mock Recharts to avoid layout issues in JSDOM (using require('react').createElement for hoisting safety in pure .ts)
vi.mock("recharts", () => ({
  ResponsiveContainer: ({ children }: any) =>
    require("react").createElement("div", null, children),
  BarChart: ({ children, data }: any) =>
    require("react").createElement(
      "div",
      { "data-chart-data": JSON.stringify(data ?? []) },
      children
    ),
  Bar: () => require("react").createElement("div"),
  LineChart: ({ children }: any) =>
    require("react").createElement("div", null, children),
  Line: () => require("react").createElement("div"),
  AreaChart: ({ children }: any) =>
    require("react").createElement("div", null, children),
  Area: () => require("react").createElement("div"),
  XAxis: () => require("react").createElement("div"),
  YAxis: () => require("react").createElement("div"),
  CartesianGrid: () => require("react").createElement("div"),
  Tooltip: () => require("react").createElement("div"),
  Legend: () => require("react").createElement("div"),
}));

// Mock useAccount
vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({
    selectedAccount: "mock-account",
  }),
}));

// Mock idb-keyval
vi.mock("idb-keyval", () => ({
  get: vi.fn(),
  set: vi.fn(),
}));

const mockData = {
  data: {
    "2026-05-30": 3,
    "2026-05-29": 5,
  },
  commits: [{ sha: "123", message: "commit 1", date: "2026-05-30" }],
  sources: {
    github: { "2026-05-30": 3 },
  },
};

describe("ContributionGraph - private data isolation", () => {
  beforeEach(() => {
    vi.clearAllMocks();

    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation(() =>
        Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve(mockData),
        } as Response)
      )
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  it("preserves the applied contribution range until valid draft dates are applied", async () => {
    renderWithIntl(React.createElement(ContributionGraph));

    await screen.findByText("3 commits");

    function selectDate(label: string, date: string) {
      const [year, month] = date.split("-");

      fireEvent.click(
        screen.getByRole("button", {
          name: new RegExp(`^${label}(?::|$)`),
        })
      );

      fireEvent.change(screen.getByRole("combobox", { name: "Year" }), {
        target: { value: year },
      });

      fireEvent.change(screen.getByRole("combobox", { name: "Month" }), {
        target: { value: String(Number(month) - 1) },
      });

      fireEvent.click(screen.getByRole("button", { name: date }));
    }

    const contributionRequests = () =>
      vi
        .mocked(fetch)
        .mock.calls.filter(
          ([url]) =>
            typeof url === "string" &&
            url.includes("/api/metrics/contributions?")
        );

    // Open the custom date range picker.
    fireEvent.click(
      screen.getByRole("button", {
        name: "Select custom date range",
      })
    );

    // Apply a valid date range.
    selectDate("Start date", "2026-01-01");
    selectDate("End date", "2026-01-31");

    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect(
        contributionRequests().some(
          ([url]) =>
            String(url).includes("from=2026-01-01") &&
            String(url).includes("to=2026-01-31")
        )
      ).toBe(true);
    });

    await screen.findByText("3 commits");

    const requestCount = contributionRequests().length;

    // Reopen the applied custom range.
    fireEvent.click(
      screen.getByRole("button", {
        name: /Jan 1.*Jan 31/i,
      })
    );

    // Edit draft dates without applying.
    selectDate("Start date", "2026-06-15");
    selectDate("End date", "2026-06-01");

    expect(contributionRequests()).toHaveLength(requestCount);

    // Applying invalid dates must not trigger a request.
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    expect(
      screen.getByText("Start date must be before end date.")
    ).toBeTruthy();

    expect(contributionRequests()).toHaveLength(requestCount);

    // Previously applied data must remain visible.
    expect(screen.getByText("3 commits")).toBeTruthy();

    // Correct the draft dates without applying.
    selectDate("Start date", "2026-06-01");
    selectDate("End date", "2026-06-30");

    expect(contributionRequests()).toHaveLength(requestCount);

    // Apply the corrected range.
    fireEvent.click(screen.getByRole("button", { name: "Apply" }));

    await waitFor(() => {
      expect(contributionRequests()).toHaveLength(requestCount + 1);

      expect(
        contributionRequests().some(
          ([url]) =>
            String(url).includes("from=2026-06-01") &&
            String(url).includes("to=2026-06-30")
        )
      ).toBe(true);
    });

    await screen.findByText("3 commits");
  });
  it("fetches authenticated metrics without reading or persisting browser data", async () => {
    renderWithIntl(React.createElement(ContributionGraph));
    await waitFor(() => expect(screen.getByText("3 commits")).toBeTruthy());
    expect(
      screen.getByRole("combobox", { name: "Filter by repository" })
    ).toBeTruthy();
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
    expect(fetch).toHaveBeenCalledWith(
      expect.stringContaining("/api/metrics/contributions")
    );
  });

  it("renders zero commits instead of NaN for empty contribution ranges", async () => {
    vi.mocked(get).mockResolvedValue(undefined);
    vi.stubGlobal(
      "fetch",
      vi.fn().mockImplementation((url) => {
        if (
          typeof url === "string" &&
          url.includes("/api/metrics/contributions")
        ) {
          return Promise.resolve({
            ok: true,
            status: 200,
            json: () =>
              Promise.resolve({
                data: {
                  "2026-05-30": undefined,
                },
                commits: [],
                sources: {
                  github: {
                    "2026-05-30": undefined,
                  },
                },
              }),
          } as Response);
        }

        return Promise.resolve({
          ok: true,
          status: 200,
          json: () => Promise.resolve({ repos: [] }),
        } as Response);
      })
    );

    renderWithIntl(React.createElement(ContributionGraph));

    await waitFor(() => {
      expect(screen.getByText("0 commits")).toBeTruthy();
    });

    expect(screen.queryByText(/NaN commits/i)).toBeNull();
  });

  it.each([Date.now(), Date.now() - 90 * 60 * 1000])(
    "ignores another account?s stored data with timestamp %i",
    async (timestamp) => {
      vi.mocked(get).mockResolvedValue({
        data: [{ day: "2026-05-30", commits: 999 }],
        commits: [],
        timestamp,
      });
      renderWithIntl(React.createElement(ContributionGraph));
      await waitFor(() => expect(screen.getByText("3 commits")).toBeTruthy());
      expect(screen.queryByText("999 commits")).toBeNull();
      expect(get).not.toHaveBeenCalled();
      expect(set).not.toHaveBeenCalled();
    }
  );

  it("shows a network error without exposing persisted private history", async () => {
    vi.mocked(get).mockResolvedValue({
      data: [{ day: "2026-05-30", commits: 999 }],
      commits: [],
      timestamp: Date.now(),
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(new Error("Network unavailable"))
    );
    renderWithIntl(React.createElement(ContributionGraph));
    await waitFor(() =>
      expect(screen.getByText(/Failed to load contribution data/)).toBeTruthy()
    );
    expect(screen.queryByText("999 commits")).toBeNull();
    expect(get).not.toHaveBeenCalled();
    expect(set).not.toHaveBeenCalled();
  });

  it("ignores an older comparison response after switching users", async () => {
    let resolveAlice!: (response: Response) => void;
    let resolveBob!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("username=alice")) {
          return new Promise<Response>((resolve) => {
            resolveAlice = resolve;
          });
        }
        if (url.includes("username=bob")) {
          return new Promise<Response>((resolve) => {
            resolveBob = resolve;
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve(
              url.includes("/api/metrics/repos") ? { repos: [] } : mockData
            ),
        } as Response);
      })
    );

    renderWithIntl(React.createElement(ContributionGraph));
    await waitFor(() => expect(screen.getByText("3 commits")).toBeTruthy());

    act(() => {
      window.dispatchEvent(
        new CustomEvent("devtrack:compare-user", {
          detail: { username: "alice" },
        })
      );
    });
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("username=alice")
      )
    );

    act(() => {
      window.dispatchEvent(
        new CustomEvent("devtrack:compare-user", {
          detail: { username: "bob" },
        })
      );
    });
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("username=bob")
      )
    );

    await act(async () => {
      resolveBob!({
        ok: true,
        json: async () => ({ data: { "2026-05-28": 2 } }),
      } as Response);
    });
    await act(async () => {
      resolveAlice!({
        ok: true,
        json: async () => ({ data: { "2026-05-27": 7 } }),
      } as Response);
    });

    await waitFor(() => {
      const chart = document.querySelector("[data-chart-data]");
      expect(chart?.getAttribute("data-chart-data")).toContain("2026-05-28");
      expect(chart?.getAttribute("data-chart-data")).not.toContain(
        "2026-05-27"
      );
    });
  });

  it("ignores a pending response from a cleared comparison after starting another", async () => {
    let resolveAlice!: (response: Response) => void;
    let resolveBob!: (response: Response) => void;
    vi.stubGlobal(
      "fetch",
      vi.fn((input: RequestInfo | URL) => {
        const url = String(input);
        if (url.includes("username=alice")) {
          return new Promise<Response>((resolve) => {
            resolveAlice = resolve;
          });
        }
        if (url.includes("username=bob")) {
          return new Promise<Response>((resolve) => {
            resolveBob = resolve;
          });
        }
        return Promise.resolve({
          ok: true,
          status: 200,
          json: () =>
            Promise.resolve(
              url.includes("/api/metrics/repos") ? { repos: [] } : mockData
            ),
        } as Response);
      })
    );

    renderWithIntl(React.createElement(ContributionGraph));
    await waitFor(() => expect(screen.getByText("3 commits")).toBeTruthy());
    act(() => {
      window.dispatchEvent(
        new CustomEvent("devtrack:compare-user", {
          detail: { username: "alice" },
        })
      );
    });
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("username=alice")
      )
    );

    fireEvent.click(screen.getByRole("button", { name: /clear comparison/i }));
    await waitFor(() => expect(screen.getByText("3 commits")).toBeTruthy());
    act(() => {
      window.dispatchEvent(
        new CustomEvent("devtrack:compare-user", {
          detail: { username: "bob" },
        })
      );
    });
    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        expect.stringContaining("username=bob")
      )
    );
    await act(async () => {
      resolveBob!({
        ok: true,
        json: async () => ({ data: { "2026-05-28": 2 } }),
      } as Response);
    });
    await act(async () => {
      resolveAlice!({
        ok: true,
        json: async () => ({ data: { "2026-05-27": 7 } }),
      } as Response);
    });

    await waitFor(() => {
      const chart = document.querySelector("[data-chart-data]");
      expect(chart?.getAttribute("data-chart-data")).toContain("2026-05-28");
      expect(chart?.getAttribute("data-chart-data")).not.toContain(
        "2026-05-27"
      );
    });
  });
});

// Original logic tests preserved
describe("ContributionGraph - original logic mapping", () => {
  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });
  it("level 1-4 cells have different background colors", () => {
    const getLevel = (count: number): number => {
      if (count === 0) return 0;
      if (count < 3) return 1;
      if (count < 6) return 2;
      if (count < 10) return 3;
      return 4;
    };
    expect(getLevel(0)).toBe(0);
    expect(getLevel(1)).toBe(1);
    expect(getLevel(5)).toBe(2);
    expect(getLevel(7)).toBe(3);
    expect(getLevel(10)).toBe(4);
  });

  it("parses date strings correctly", () => {
    const dateStr = "2024-07-03";
    const parsed = new Date(dateStr);
    expect(parsed.getFullYear()).toBe(2024);
    expect(parsed.getMonth()).toBe(6);
    expect(parsed.getDate()).toBe(3);
  });
  it("allows the local current date in the custom date picker", async () => {
    vi.stubEnv("TZ", "Asia/Kolkata");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-05-30T20:00:00.000Z"));

    renderWithIntl(React.createElement(ContributionGraph));

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Select custom date range" })
      ).toBeTruthy();
    });

    fireEvent.click(
      screen.getByRole("button", { name: "Select custom date range" })
    );

    // Open the start date picker.
    fireEvent.click(
      screen.getByRole("button", {
        name: /^Start date(?::|$)/i,
      })
    );

    // The local current date must be selectable.
    const localTodayStart = screen.getByRole("button", {
      name: "2026-05-31",
    }) as HTMLButtonElement;

    expect(localTodayStart.disabled).toBe(false);

    // Future months must not be selectable.
    expect(
      (
        screen.getByRole("button", {
          name: "Next month",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);

    // Select the start date.
    fireEvent.click(
      screen.getByRole("button", {
        name: "2026-05-01",
      })
    );

    // Open the end date picker.
    fireEvent.click(
      screen.getByRole("button", {
        name: /^End date(?::|$)/i,
      })
    );

    // The end date must default to the local current date.
    const localTodayEnd = screen.getByRole("button", {
      name: "2026-05-31",
    }) as HTMLButtonElement;

    expect(localTodayEnd.disabled).toBe(false);
    expect(localTodayEnd.getAttribute("aria-pressed")).toBe("true");

    // The end date picker must also prevent future months.
    expect(
      (
        screen.getByRole("button", {
          name: "Next month",
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });
});
