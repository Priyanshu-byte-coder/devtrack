import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import messages from "../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const deadline = "2026-12-20T23:59:59.999Z";
const title = "Finish a project";

async function showGoal(now: string, current = 0, withDeadline = true) {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(now));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () =>
      Response.json({
        goals: [
          {
            id: "deadline-goal",
            title,
            target: 7,
            current,
            unit: "hours",
            recurrence: "none",
            ...(withDeadline ? { deadline } : {}),
            is_public: false,
            period_start: "2026-12-10T00:00:00Z",
            last_synced_at: now,
            week_start: null,
            last_period: null,
          },
        ],
      })
    )
  );

  await act(async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
        <GoalTracker />
      </NextIntlClientProvider>
    );
  });
  return screen.getByRole("listitem", { name: /Goal: Finish a project/ });
}

it.each([
  ["2026-12-19T12:00:00Z", /1d left/],
  ["2026-12-20T12:00:00Z", /Due today/],
  ["2026-12-21T00:00:00Z", /Overdue/],
] as const)("uses the stored UTC calendar date at %s", async (now, label) => {
  const card = await showGoal(now);
  expect(card).toHaveAccessibleName(label);
});

it("keeps completion ahead of the overdue label", async () => {
  const card = await showGoal("2026-12-21T12:00:00Z", 7);
  expect(card).toHaveAccessibleName(/Completed/i);
  expect(card).not.toHaveAccessibleName(/Overdue/i);
});

it("renders a goal with an omitted deadline without a deadline label", async () => {
  const card = await showGoal("2026-12-21T12:00:00Z", 0, false);
  expect(card).not.toHaveAccessibleName(/Overdue|Due today|d left/i);
});
