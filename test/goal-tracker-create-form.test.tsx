import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import messages from "../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

function setupGoalForm(unit: "commits" | "prs" | "hours", refreshStatus = 200) {
  let created = false;
  const goal = {
    id: "new-goal",
    title: "Finish a project",
    target: 7,
    current: 0,
    unit,
    recurrence: "none",
    deadline: null,
    is_public: false,
    period_start: "2026-12-01T00:00:00Z",
    week_start: null,
    last_synced_at: "2026-12-01T00:00:00Z",
    last_period: null,
  };
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/goals" && init?.method === "POST") {
      created = true;
      return Response.json({ goal }, { status: 201 });
    }
    if (url === "/api/goals/sync" && init?.method === "POST") {
      return Response.json(
        refreshStatus === 200 ? {} : { error: "Retry later" },
        { status: refreshStatus }
      );
    }
    if (url === "/api/goals" && !init?.method) {
      return Response.json(
        { goals: created ? [goal] : [] },
        { status: created && unit === "hours" ? refreshStatus : 200 }
      );
    }
    throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <GoalTracker />
    </NextIntlClientProvider>
  );

  return {
    goal,
    requests: () =>
      fetchMock.mock.calls.map(
        ([url, init]) => `${init?.method ?? "GET"} ${url}`
      ),
  };
}

async function createGoal(title: string, unit: string) {
  const titleField = await screen.findByRole("textbox", { name: "Goal title" });
  fireEvent.change(titleField, { target: { value: title } });
  fireEvent.change(screen.getByRole("combobox", { name: "Unit" }), {
    target: { value: unit },
  });
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name: "Create goal" }));
  });
  expect(titleField).toHaveValue("");
  expect(titleField).toBeEnabled();
}

describe("GoalTracker create form", () => {
  it("exposes the selected recurrence without submitting the form", async () => {
    const { requests } = setupGoalForm("commits");
    const once = await screen.findByRole("button", { name: "One-time" });
    const weekly = screen.getByRole("button", { name: "Weekly" });
    expect(once).toHaveAttribute("aria-pressed", "true");

    fireEvent.click(weekly);

    expect(once).toHaveAttribute("aria-pressed", "false");
    expect(weekly).toHaveAttribute("aria-pressed", "true");
    expect(requests()).toEqual(["GET /api/goals"]);
  });

  afterEach(() => vi.unstubAllGlobals());

  it.each(["commits", "prs", "hours"] as const)(
    "refreshes once after creating a %s goal",
    async (unit) => {
      const { goal, requests } = setupGoalForm(unit);
      await createGoal(goal.title, unit);

      expect(screen.getByText(goal.title)).toBeInTheDocument();
      expect(requests()).toEqual([
        "GET /api/goals",
        "POST /api/goals",
        ...(unit === "hours" ? [] : ["POST /api/goals/sync"]),
        "GET /api/goals",
      ]);
    }
  );

  it("reports that the goal was saved if refreshing a manual goal fails", async () => {
    const { goal, requests } = setupGoalForm("hours", 500);
    await createGoal(goal.title, goal.unit);

    expect(
      screen.getByText(
        /Goal created, but refreshing goals failed\. Please try refreshing\./
      )
    ).toBeInTheDocument();
    expect(requests()).toEqual([
      "GET /api/goals",
      "POST /api/goals",
      "GET /api/goals",
    ]);
  });

  it("keeps the sync error without retrying a rate-limited sync", async () => {
    const { goal, requests } = setupGoalForm("commits", 429);
    await createGoal(goal.title, goal.unit);

    expect(screen.getByText(/Retry later/)).toBeInTheDocument();
    expect(requests()).toEqual([
      "GET /api/goals",
      "POST /api/goals",
      "POST /api/goals/sync",
    ]);
  });
});
