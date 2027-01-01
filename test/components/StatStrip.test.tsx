import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import { syncDashboard } from "@/lib/dashboard-sync";
import SyncDataButton from "@/components/SyncDataButton";
import StatStrip from "@/components/dashboard/StatStrip";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

vi.mock("@/components/motion/AnimatedNumber", () => ({
  AnimatedNumber: ({ value }: { value: number }) => <span>{value}</span>,
}));

const summary = {
  commits: { current: 2, previous: 10 },
  prs: { thisWeek: { merged: 0 }, lastWeek: { merged: 3 } },
  activeDays: { thisWeek: 1, lastWeek: 5 },
  streak: 4,
};

function renderWith(body: unknown) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(body))
  );
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <StatStrip />
    </NextIntlClientProvider>
  );
}

describe("StatStrip", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("says it is loading instead of showing zeros", () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise<Response>(() => {}))
    );
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <StatStrip />
      </NextIntlClientProvider>
    );

    expect(screen.getByRole("status")).toHaveTextContent("Loading…");
    expect(container.querySelectorAll(".num-wait")).toHaveLength(4);
    expect(container.textContent).not.toMatch(/\d/);
  });

  it("compares complete totals with last week", async () => {
    renderWith({ ...summary, complete: true });

    expect(await screen.findByText("8 vs last week")).toBeInTheDocument();
    expect(screen.queryByText("Partial data")).not.toBeInTheDocument();
  });

  it("refreshes the weekly summary with a plain fetch and reports HTTP errors", async () => {
    renderWith({ ...summary, complete: true });
    await screen.findByText("8 vs last week");
    vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }));

    await act(async () => {
      await expect(syncDashboard()).rejects.toThrow(
        "Failed to fetch weekly summary"
      );
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch).toHaveBeenLastCalledWith(
      expect.stringContaining("/api/metrics/weekly-summary?")
    );
  });

  it("keeps the synced summary when the initial fetch finishes last", async () => {
    let finishInitial!: (response: Response) => void;
    const initial = new Promise<Response>((resolve) => {
      finishInitial = resolve;
    });
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockReturnValueOnce(initial)
        .mockResolvedValueOnce(Response.json({ ...summary, complete: true }))
    );
    render(
      <NextIntlClientProvider locale="en" messages={en}>
        <StatStrip />
        <SyncDataButton />
      </NextIntlClientProvider>
    );
    fireEvent.click(screen.getByRole("button"));
    await screen.findByText("8 vs last week");
    await act(async () => {
      finishInitial(
        Response.json({ ...summary, commits: { current: 10, previous: 10 } })
      );
    });
    expect(screen.getByText("8 vs last week")).toBeInTheDocument();
  });

  it("says once, in plain sight, that the numbers could not be loaded", async () => {
    renderWith({ error: "Failed" });

    expect(await screen.findByText("Unavailable right now")).toBeVisible();
    expect(screen.getAllByText("?")).toHaveLength(4);
  });

  it("marks partial totals instead of comparing them with last week", async () => {
    renderWith({ ...summary, complete: false });

    expect(await screen.findAllByText("Partial data")).toHaveLength(3);
    expect(screen.queryByText(/vs last week/)).not.toBeInTheDocument();
  });
});
