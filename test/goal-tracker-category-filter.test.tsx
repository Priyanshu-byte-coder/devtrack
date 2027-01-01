import "@testing-library/jest-dom/vitest";
import {
  fireEvent,
  render,
  screen,
  within,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import messages from "../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

afterEach(() => vi.unstubAllGlobals());

it("keeps the uncategorized goal accessible after deleting the last categorized goal", async () => {
  const base = {
    target: 7,
    current: 0,
    unit: "hours",
    recurrence: "none",
    deadline: null,
    is_public: false,
    period_start: "2026-12-01T00:00:00Z",
    week_start: null,
    last_synced_at: null,
    last_period: null,
  };
  const remaining = {
    ...base,
    id: "reading",
    title: "Read a chapter",
    category: null,
  };
  const categorized = {
    ...base,
    id: "work",
    title: "Finish report",
    category: "work",
  };
  let goals = [remaining, categorized];
  const fetchMock = vi.fn(async (url: string, init?: RequestInit) => {
    if (url === "/api/goals/work" && init?.method === "DELETE") {
      goals = [remaining];
      return Response.json({ success: true });
    }
    if (url === "/api/goals") return Response.json({ goals });
    if (url === "/api/goals/history") return Response.json({ history: [] });
    throw new Error("Unexpected request " + url);
  });
  vi.stubGlobal("fetch", fetchMock);
  render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <GoalTracker />
    </NextIntlClientProvider>
  );
  expect(await screen.findByText("Read a chapter")).toBeVisible();
  const filters = screen.getByRole("group", {
    name: "Filter goals by category",
  });
  fireEvent.click(within(filters).getByRole("button", { name: "Work" }));
  expect(screen.queryByText("Read a chapter")).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole("button", { name: /Delete.*Finish report/i })
  );
  fireEvent.click(
    await screen.findByRole("button", { name: "Permanently Delete" })
  );
  await waitFor(() =>
    expect(fetchMock).toHaveBeenCalledWith("/api/goals/work", {
      method: "DELETE",
    })
  );
  expect(goals).toEqual([remaining]);
  expect(
    screen.queryByRole("group", { name: "Filter goals by category" })
  ).not.toBeInTheDocument();
  expect(screen.queryByText("Read a chapter")).toBeInTheDocument();
});
