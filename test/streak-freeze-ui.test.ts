import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { toast } from "sonner";
import { formatFreezeDate, useStreakTracker } from "@/hooks/useStreakTracker";

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: null }),
}));
vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value: number) => value }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("html-to-image", () => ({ toPng: vi.fn() }));

const streak = {
  current: 3,
  longest: 3,
  lastCommitDate: "2026-11-01",
  totalActiveDays: 3,
  freezeDates: [],
};

function stubFetch(postResponse: { status: number; body: unknown }) {
  const calls: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      calls.push(`${init?.method ?? "GET"} ${url}`);
      if (url.startsWith("/api/streak/freeze") && init?.method === "POST") {
        return {
          ok: postResponse.status < 400,
          status: postResponse.status,
          json: async () => postResponse.body,
        };
      }
      if (url.startsWith("/api/streak/freeze")) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            hasFreeze: false,
            freezeDate: null,
            nextAvailable: "2026-11-08",
          }),
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () =>
          url.includes("/api/metrics/streak")
            ? streak
            : { days: 365, total: 0, data: {} },
      };
    })
  );
  return calls;
}

async function mount(options?: Parameters<typeof useStreakTracker>[0]) {
  const hook = renderHook(() => useStreakTracker(options));
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
  return hook;
}

describe("streak freeze cooldown in the UI", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => vi.unstubAllGlobals());

  it("exposes nextAvailable from the freeze status", async () => {
    stubFetch({ status: 201, body: {} });
    const { result } = await mount();
    expect(result.current.freeze?.nextAvailable).toBe("2026-11-08");
  });

  it("shows the translated cooldown reason instead of the generic error", async () => {
    stubFetch({
      status: 409,
      body: {
        error: "Streak freezes are limited to one every 7 days.",
        code: "freeze_cooldown",
        next_available: "2026-11-08",
      },
    });
    const t = vi.fn(
      (key: string, values?: Record<string, string>) => `${key}|${values?.date}`
    );
    const { result } = await mount({ t, locale: "en" });

    await act(async () => {
      await result.current.handleApplyFreeze();
    });

    expect(t).toHaveBeenCalledWith("streakTracker.freezeCooldownError", {
      date: formatFreezeDate("2026-11-08", "en"),
    });
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(toast.error).toHaveBeenCalledWith(
      `streakTracker.freezeCooldownError|${formatFreezeDate("2026-11-08", "en")}`
    );
    expect(toast.error).not.toHaveBeenCalledWith(
      "Failed to activate streak freeze."
    );
  });

  it("uses the 409 answer for the freeze state instead of a cached re-fetch", async () => {
    stubFetch({
      status: 409,
      body: { code: "freeze_cooldown", next_available: "2026-11-15" },
    });
    const { result } = await mount();
    expect(result.current.freeze?.nextAvailable).toBe("2026-11-08");

    await act(async () => {
      await result.current.handleApplyFreeze();
    });

    expect(result.current.freeze).toEqual({
      hasFreeze: false,
      freezeDate: null,
      nextAvailable: "2026-11-15",
    });
    expect(result.current.freezeLoading).toBe(false);
  });

  it("falls back to English when no translator is given", async () => {
    stubFetch({
      status: 409,
      body: { code: "freeze_cooldown", next_available: "2026-11-08" },
    });
    const { result } = await mount({ locale: "en" });

    await act(async () => {
      await result.current.handleApplyFreeze();
    });

    expect(toast.error).toHaveBeenCalledWith(
      expect.stringContaining("one every 7 days")
    );
  });

  it("keeps the generic error for other failures", async () => {
    stubFetch({ status: 500, body: { error: "Failed to apply freeze." } });
    const { result } = await mount();

    await act(async () => {
      await result.current.handleApplyFreeze();
    });

    expect(toast.error).toHaveBeenCalledWith(
      "Failed to activate streak freeze."
    );
  });

  it("formats the date without shifting it across timezones", () => {
    expect(formatFreezeDate("2026-11-08", "en")).toBe("Nov 8, 2026");
    expect(formatFreezeDate("2026-11-08", "es")).toContain("2026");
  });
});
