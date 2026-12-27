import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import messages from "../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

describe("GoalTracker theme tokens", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("uses semantic colors for category badges, goal statuses and progress", async () => {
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

    expect(within(side).getByText("Side Project")).toHaveClass(
      "[--goal-category-color:var(--chart-7)]",
      "[[data-theme=synthwave]_&]:[--goal-category-color:var(--chart-4)]",
      "text-[var(--goal-category-color)]",
      "bg-[color-mix(in_srgb,var(--goal-category-color)_10%,transparent)]",
      "border-[var(--goal-category-color)]"
    );
    expect(within(work).getByText("Work")).toHaveClass(
      "text-accent",
      "bg-accent/10",
      "border-accent/30"
    );
    expect(within(dsa).getByText("DSA")).toHaveClass(
      "text-warning",
      "bg-warning/10",
      "border-warning/30"
    );
    expect(within(oss).getByText("Open Source")).toHaveClass(
      "text-success",
      "bg-success/10",
      "border-success/30"
    );
    expect(side.querySelector(".text-warning")).not.toBeNull();
    expect(work.querySelector(".text-destructive")).not.toBeNull();
    expect(dsa.querySelector(".text-success")).not.toBeNull();
    expect(within(side).getByRole("button", { name: /Increment/ })).toHaveClass(
      "bg-accent",
      "text-background",
      "hover:bg-accent/90"
    );
    expect(within(dsa).getByRole("progressbar")).toHaveClass("bg-success");
    const surpassed = within(oss).getByRole("progressbar");
    expect(surpassed).toHaveClass("bg-success");
    expect(surpassed.className).not.toMatch(/\bshadow-/);
    expect(surpassed.parentElement).toHaveClass("ring-success/40");

    const sideFilter = screen.getByRole("button", { name: "Side Project" });
    fireEvent.click(sideFilter);
    expect(sideFilter).toHaveAttribute("aria-pressed", "true");
    expect(sideFilter).toHaveClass(
      "[--goal-category-color:var(--chart-7)]",
      "[[data-theme=synthwave]_&]:[--goal-category-color:var(--chart-4)]",
      "bg-[color-mix(in_srgb,var(--goal-category-color)_20%,transparent)]"
    );
    expect(screen.queryByRole("listitem", { name: /Work fixture/ })).toBeNull();
  });
});
