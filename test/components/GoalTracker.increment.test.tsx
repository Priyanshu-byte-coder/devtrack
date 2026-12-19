import React, { type ReactNode } from "react";
import { act, renderHook, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import { useGoalTracker } from "@/components/GoalTracker";
import messages from "../../messages/en.json";

const goal = {
  id: "manual",
  title: "Read",
  current: 1,
  target: 4,
  unit: "books",
  recurrence: "none" as const,
  deadline: null,
  is_public: false,
  period_start: "2026-12-18",
  last_synced_at: null,
  week_start: null,
  last_period: null,
};

function wrapper({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

it("sends one save per pending goal and displays the returned progress", async () => {
  let respond!: (response: Response) => void;
  const save = vi.fn(
    () =>
      new Promise<Response>((resolve) => {
        respond = resolve;
      })
  );
  vi.stubGlobal(
    "fetch",
    vi.fn((url) =>
      url === "/api/goals"
        ? Promise.resolve(Response.json({ goals: [goal] }))
        : url === "/api/goals/manual"
          ? save()
          : Promise.resolve(Response.json({}))
    )
  );
  const { result } = renderHook(useGoalTracker, { wrapper });
  await waitFor(() => expect(result.current.loading).toBe(false));

  let pending!: Promise<void>;
  act(() => {
    pending = result.current.handleIncrement(goal);
    void result.current.handleIncrement(goal);
  });
  expect(save).toHaveBeenCalledTimes(1);
  expect(result.current.incrementingIds.has(goal.id)).toBe(true);
  expect(result.current.goals[0].current).toBe(1);
  await act(async () => {
    respond(Response.json({ goal: { current: 3 } }));
    await pending;
  });
  expect(result.current.goals[0].current).toBe(3);
  expect(result.current.incrementingIds.has(goal.id)).toBe(false);
});

it.each(["http", "network"] as const)(
  "preserves progress and allows a retry after a %s failure",
  async (failure) => {
    const save = vi
      .fn()
      .mockImplementationOnce(() =>
        failure === "http"
          ? Promise.resolve(new Response(null, { status: 500 }))
          : Promise.reject(new Error("offline"))
      )
      .mockResolvedValueOnce(Response.json({ goal: { current: 2 } }));
    vi.stubGlobal(
      "fetch",
      vi.fn((url) =>
        url === "/api/goals"
          ? Promise.resolve(Response.json({ goals: [goal] }))
          : url === "/api/goals/manual"
            ? save()
            : Promise.resolve(Response.json({}))
      )
    );
    const { result } = renderHook(useGoalTracker, { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(() => result.current.handleIncrement(goal));
    expect(result.current.goals[0].current).toBe(1);
    expect(result.current.incrementError).toBe(
      "Could not update goal progress. Try again."
    );
    expect(result.current.incrementingIds.has(goal.id)).toBe(false);
    await act(() => result.current.handleIncrement(goal));
    expect(save).toHaveBeenCalledTimes(2);
    expect(result.current.goals[0].current).toBe(2);
    expect(result.current.incrementError).toBeNull();
  }
);
