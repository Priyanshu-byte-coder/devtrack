import { expect, it, vi } from "vitest";
import { registerDashboardRefresh, syncDashboard } from "@/lib/dashboard-sync";

it("shares an in-flight sync and drops unmounted widgets from the next attempt", async () => {
  const refresh = vi.fn(async () => {});
  const unregister = registerDashboardRefresh(refresh);
  try {
    const pending = syncDashboard();
    expect(syncDashboard()).toBe(pending);
    await pending;
  } finally {
    unregister();
  }
  await syncDashboard();
  expect(refresh).toHaveBeenCalledTimes(1);
});

it("retries after a failed refresh", async () => {
  const refresh = vi
    .fn()
    .mockRejectedValueOnce(new Error("offline"))
    .mockResolvedValueOnce(undefined);
  const unregister = registerDashboardRefresh(refresh);
  try {
    await expect(syncDashboard()).rejects.toThrow("offline");
    await expect(syncDashboard()).resolves.toBeUndefined();
    expect(refresh).toHaveBeenCalledTimes(2);
  } finally {
    unregister();
  }
});
