import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import messages from "../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

describe("GoalTracker states", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("marks each goal with its category and status", async () => {
    const day = (offset: number) =>
      new Date(Date.now() + offset * 86_400_000).toISOString();
    const base = {
      target: 7,
      unit: "hours",
      recurrence: "none",
      deadline: null,
      is_public: false,
      period_start: day(-5),
      last_synced_at: null,
      week_start: null,
      last_period: null,
    };
    const goals = [
      {
        ...base,
        id: "side",
        title: "Side fixture",
        category: "side-project",
        current: 3,
        deadline: day(4),
      },
      {
        ...base,
        id: "work",
        title: "Work fixture",
        category: "work",
        current: 0,
        deadline: day(-2),
      },
      { ...base, id: "dsa", title: "DSA fixture", category: "dsa", current: 7 },
      {
        ...base,
        id: "oss",
        title: "OSS fixture",
        category: "open-source",
        current: 9,
      },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json({ goals }))
    );
    render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <GoalTracker />
      </NextIntlClientProvider>
    );
    const side = await screen.findByRole("listitem", { name: /Side fixture/ });
    const work = screen.getByRole("listitem", { name: /Work fixture/ });
    const dsa = screen.getByRole("listitem", { name: /DSA fixture/ });
    const oss = screen.getByRole("listitem", { name: /OSS fixture/ });

    expect(within(side).getByText("Side Project")).toBeInTheDocument();
    expect(within(work).getByText("Work")).toBeInTheDocument();
    expect(within(dsa).getByText("DSA")).toBeInTheDocument();
    expect(within(oss).getByText("Open Source")).toBeInTheDocument();

    expect(side.querySelector("[data-warn]")).not.toBeNull();
    expect(work.querySelector("[data-bad]")).not.toBeNull();
    expect(dsa.querySelector("[data-good]")).not.toBeNull();
    expect(side).not.toHaveAttribute("data-done");
    expect(dsa).toHaveAttribute("data-done");
    expect(oss).toHaveAttribute("data-done");
    expect(within(side).getByRole("button", { name: /Increment/ })).toHaveClass(
      "nd-btn"
    );

    const sideFilter = screen.getByRole("button", { name: "Side Project" });
    fireEvent.click(sideFilter);
    expect(sideFilter).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("listitem", { name: /Work fixture/ })).toBeNull();
  });
});
