import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

vi.mock("next-intl", async (importOriginal) => {
  const actual = await importOriginal<typeof import("next-intl")>();
  return {
    ...actual,
    useLocale: () => "en",
  };
});

import CIAnalytics from "../../src/components/CIAnalytics";

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: null }),
}));

const ciData = {
  successRate: 95,
  averageDurationMinutes: 3,
  flakiestWorkflow: null,
  totalRuns: 42,
  reposChecked: 5,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe("CIAnalytics - Issue analytics match (#3878)", () => {
  beforeEach(() => {
    global.fetch = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/metrics/ci")) {
        return Promise.resolve({
          status: 200,
          ok: true,
          headers: { get: () => null },
          json: () => Promise.resolve(ciData),
        });
      }
      return Promise.reject(new Error("Unknown URL"));
    }) as any;
  });

  afterEach(() => {
    cleanup();
    vi.clearAllMocks();
  });

  it("renders the four stat tiles with their values", async () => {
    renderWithIntl(<CIAnalytics />);
    await waitFor(() => expect(screen.getByText("Success Rate")).toBeVisible());
    expect(screen.getByText("95%")).toBeVisible();
    expect(screen.getByText("3m")).toBeVisible();
    expect(screen.getByText("42")).toBeVisible();
    expect(screen.getByText("5")).toBeVisible();
  });

  it("uses a square Refresh button", async () => {
    renderWithIntl(<CIAnalytics />);
    const refresh = await screen.findByRole("button", { name: "Refresh" });
    expect(refresh.className).not.toContain("rounded-md");
  });

  it("lays the stat tiles out like Issue analytics (2 cols, 4 on sm+)", async () => {
    const { container } = renderWithIntl(<CIAnalytics />);
    await waitFor(() => expect(screen.getByText("Success Rate")).toBeVisible());
    const grid = container.querySelector(
      ".grid.grid-cols-2.gap-3.sm\\:grid-cols-4"
    );
    expect(grid).not.toBeNull();
  });

  it("gives each stat tile its own colour key", async () => {
    const { container } = renderWithIntl(<CIAnalytics />);
    await waitFor(() => expect(screen.getByText("Success Rate")).toBeVisible());
    const cells = container.querySelectorAll(".stat-cell");
    expect(cells.length).toBeGreaterThanOrEqual(4);
    const colours = Array.from(cells)
      .slice(0, 4)
      .map((cell) => (cell as HTMLElement).style.getPropertyValue("--stat-c"));
    expect(new Set(colours).size).toBe(4);
    expect(colours).toContain("#34d399");
    expect(colours).toContain("#6ba8ff");
    expect(colours).toContain("#fb923c");
    expect(colours).toContain("#c77dff");
  });

  it("shows loading skeleton while fetch is pending", async () => {
    let resolveFetch!: (val: unknown) => void;
    global.fetch = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        })
    ) as any;

    renderWithIntl(<CIAnalytics />);

    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(screen.getByText("Loading CI analytics")).toBeInTheDocument();

    resolveFetch({
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: () => Promise.resolve(ciData),
    });

    await waitFor(() => expect(screen.getByText("Success Rate")).toBeVisible());
  });

  it("renders empty state when totalRuns is 0", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      status: 200,
      ok: true,
      headers: { get: () => null },
      json: () =>
        Promise.resolve({
          ...ciData,
          totalRuns: 0,
        }),
    }) as any;

    renderWithIntl(<CIAnalytics />);

    await waitFor(() => {
      expect(screen.getByText("No CI runs detected")).toBeInTheDocument();
    });
  });

  it("renders flakiestWorkflow when present and re-fetches on Refresh click", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: () =>
          Promise.resolve({
            ...ciData,
            flakiestWorkflow: "e2e-tests.yml",
          }),
      })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        headers: { get: () => null },
        json: () => Promise.resolve(ciData),
      }) as any;

    renderWithIntl(<CIAnalytics />);

    await waitFor(() => {
      expect(screen.getByText(/e2e-tests\.yml/)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => {
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });
  });

  it("renders error message on non-OK response and handles 403 rate limit", async () => {
    global.fetch = vi.fn().mockResolvedValueOnce({
      status: 500,
      ok: false,
      headers: { get: () => null },
    }) as any;

    renderWithIntl(<CIAnalytics />);

    await waitFor(() => {
      expect(
        screen.getByText(
          "CI data unavailable - ensure Actions are enabled on your repos"
        )
      ).toBeInTheDocument();
    });

    const futureReset = Math.floor(Date.now() / 1000) + 600;
    global.fetch = vi.fn().mockResolvedValueOnce({
      status: 403,
      ok: false,
      headers: {
        get: (name: string) =>
          name === "X-RateLimit-Reset" ? String(futureReset) : null,
      },
    }) as any;

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    await waitFor(() => {
      expect(
        screen.getByText(/GitHub API rate limit reached\. Resets at/i)
      ).toBeInTheDocument();
    });
  });
  it("renders the card in Spanish", async () => {
    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <CIAnalytics />
      </NextIntlClientProvider>
    );
    await waitFor(() =>
      expect(screen.getByText("Tasa de éxito")).toBeVisible()
    );
    expect(screen.getByText("Analítica de CI")).toBeVisible();
    expect(
      await screen.findByRole("button", { name: "Actualizar" })
    ).toBeVisible();
  });
});
