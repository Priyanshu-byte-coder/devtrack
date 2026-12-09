import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: { githubLogin: "octocat" },
    status: "authenticated",
  }),
}));

import GoalTracker from "@/components/GoalTracker";

const goal = (id: string, unit: string, title: string) => ({
  id,
  title,
  target: 3,
  current: 1,
  unit,
  recurrence: "none",
  deadline: null,
  is_public: false,
  period_start: "2026-12-01T00:00:00.000Z",
  last_synced_at: null,
  last_period: null,
});

beforeEach(() => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      Response.json(
        url === "/api/goals"
          ? {
              goals: [
                goal("g1", "reviews", "Clear the review queue"),
                goal("g2", "open_source_prs", "Merge elsewhere"),
                goal("g3", "pages", "Read the book"),
              ],
            }
          : {}
      )
    )
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("GoalTracker with goal sync units", () => {
  it("marks every unit goal sync counts as auto-synced, with a readable label", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <GoalTracker />
      </NextIntlClientProvider>
    );
    await screen.findByText("Clear the review queue");

    expect(screen.getAllByText("Auto-synced")).toHaveLength(2);
    expect(screen.getByText("1/3 PR reviews")).toBeTruthy();
    expect(screen.getByText("1/3 open-source PRs")).toBeTruthy();
    expect(screen.getByText("1/3 pages")).toBeTruthy();

    // Synced progress can't be set by hand (PATCH /api/goals/[id] rejects it).
    expect(
      screen.queryByRole("button", {
        name: 'Increment "Clear the review queue" progress by 1',
      })
    ).toBeNull();
    expect(
      screen.queryByRole("button", {
        name: 'Increment "Merge elsewhere" progress by 1',
      })
    ).toBeNull();
    expect(
      screen.getByRole("button", {
        name: 'Increment "Read the book" progress by 1',
      })
    ).toBeTruthy();
  });
});
