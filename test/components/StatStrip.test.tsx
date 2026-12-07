import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import StatStrip from "@/components/dashboard/StatStrip";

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

  it("compares complete totals with last week", async () => {
    renderWith({ ...summary, complete: true });

    expect(await screen.findByText("8 vs last week")).toBeInTheDocument();
    expect(screen.queryByText("Partial data")).not.toBeInTheDocument();
  });

  it("marks partial totals instead of comparing them with last week", async () => {
    renderWith({ ...summary, complete: false });

    expect(await screen.findAllByText("Partial data")).toHaveLength(3);
    expect(screen.queryByText(/vs last week/)).not.toBeInTheDocument();
  });
});
