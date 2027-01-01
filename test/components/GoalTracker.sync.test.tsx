import React, { type ReactNode } from "react";
import { act, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, expect, it, vi } from "vitest";
import { useGoalTracker } from "@/components/GoalTracker";
import { syncDashboard } from "@/lib/dashboard-sync";
import messages from "../../messages/en.json";
import es from "../../messages/es.json";

function wrapper({ children }: { children: ReactNode }) {
  return (
    <NextIntlClientProvider locale="en" messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

afterEach(() => vi.unstubAllGlobals());

it("keeps dashboard sync pending until a newer goal request settles", async () => {
  const pending: Array<(response: Response) => void> = [];
  vi.stubGlobal(
    "fetch",
    vi.fn((url) =>
      url === "/api/goals"
        ? new Promise<Response>((resolve) => pending.push(resolve))
        : Promise.resolve(Response.json({}))
    )
  );
  const { result } = renderHook(() => useGoalTracker(), { wrapper });
  const settled = vi.fn();
  let dashboard!: Promise<void>;
  let manual!: Promise<void>;
  await act(async () => {
    dashboard = syncDashboard().then(settled);
  });
  await act(async () => {
    manual = result.current.handleSync();
  });
  expect(pending).toHaveLength(3);

  await act(async () => {
    pending[0](Response.json({ goals: [] }));
    pending[1](Response.json({ goals: [] }));
  });
  expect(settled).not.toHaveBeenCalled();
  expect(result.current.lastUpdated).toBeNull();
  expect(result.current.loading).toBe(true);

  await act(async () => {
    pending[2](Response.json({ goals: [] }));
    await Promise.all([dashboard, manual]);
  });
  expect(result.current.goals).toEqual([]);
  expect(result.current.loading).toBe(false);
  expect(result.current.lastUpdated).toBeInstanceOf(Date);
  expect(pending).toHaveLength(3);
});

it.each([
  [429, es.goals.errors.rateLimit],
  [500, es.goals.errors.syncFailed],
])("translates a failed sync (%i) in Spanish", async (status, expected) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) =>
      url === "/api/goals"
        ? Response.json({ goals: [] })
        : Response.json({ error: "English from the API" }, { status })
    )
  );
  const { result } = renderHook(() => useGoalTracker(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <NextIntlClientProvider locale="es" messages={es}>
        {children}
      </NextIntlClientProvider>
    ),
  });
  await act(() => result.current.handleSync());
  expect(result.current.syncError).toBe(expected);
});
