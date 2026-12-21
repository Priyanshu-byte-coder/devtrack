import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, renderHook, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import StreakTracker from "@/components/StreakTracker";
import { useStreakTracker } from "@/hooks/useStreakTracker";
import en from "../messages/en.json";

const account = vi.hoisted(() => ({ selected: null as string | null }));

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: account.selected }),
}));
vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value: number) => value }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("html-to-image", () => ({ toPng: vi.fn() }));

const FREEZE_DAY = "2026-12-04";
const REFRESH_ERROR =
  "Your freeze change was saved, but your streak couldn't be refreshed. Please try again in a moment.";

const streak = {
  current: 12,
  longest: 34,
  lastCommitDate: "2026-12-03",
  totalActiveDays: 40,
  activeDays90d: 40,
  freezeDates: [] as string[],
};
const noFreeze = { hasFreeze: false, freezeDate: null, nextAvailable: null };
const activeFreeze = {
  hasFreeze: true,
  freezeDate: FREEZE_DAY,
  nextAvailable: "2026-12-11",
};

type Reply = () => Response | Promise<Response>;
const json =
  (body: unknown, status = 200): Reply =>
  () =>
    new Response(JSON.stringify(body), { status });
const githubDown = json({ error: "GitHub API error" }, 502);
const offline: Reply = () => Promise.reject(new TypeError("Failed to fetch"));

let replies: { streak: Reply; freeze: Reply; mutation: Reply };

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "error").mockImplementation(() => {});
  account.selected = null;
  replies = {
    streak: json(streak),
    freeze: json(noFreeze),
    mutation: json({ freeze: { freeze_date: FREEZE_DAY } }, 201),
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (init?.method) return replies.mutation();
      if (url.startsWith("/api/streak/freeze")) return replies.freeze();
      if (url.startsWith("/api/metrics/streak")) return replies.streak();
      return json({ days: 365, total: 1, data: { "2026-12-03": 1 } })();
    })
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const settle = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });

async function mount() {
  const hook = renderHook(() => useStreakTracker());
  await settle();
  expect(hook.result.current.data?.current).toBe(12);
  return hook;
}

async function mountWithFreeze() {
  replies.streak = json({ ...streak, freezeDates: [FREEZE_DAY] });
  replies.freeze = json(activeFreeze);
  const hook = await mount();
  act(() => hook.result.current.setConfirmCancel(true));
  replies.mutation = json({ success: true });
  return hook;
}

describe("streak card after a freeze was saved but the re-read failed", () => {
  it.each([
    ["GitHub is down", githubDown],
    ["GitHub is rate limited", json({ error: "GITHUB_RATE_LIMITED" }, 429)],
    ["the network drops", offline],
  ])("keeps the last good streak when %s", async (_name, reply) => {
    const { result } = await mount();
    replies.streak = reply;
    replies.freeze = json(activeFreeze);

    await act(() => result.current.handleApplyFreeze());

    expect(result.current.data).toEqual(streak);
    expect(result.current.freeze).toEqual(activeFreeze);
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(vi.mocked(toast.error).mock.calls).toEqual([[REFRESH_ERROR]]);
  });

  it.each([
    ["returns an error", json({ error: "Failed" }, 500)],
    ["drops", offline],
  ])("shows the freeze as used when its read %s", async (_name, reply) => {
    const { result } = await mount();
    replies.freeze = reply;

    await act(() => result.current.handleApplyFreeze());

    expect(result.current.freeze).toMatchObject({
      hasFreeze: true,
      freezeDate: FREEZE_DAY,
    });
    expect(toast.success).toHaveBeenCalledTimes(1);
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("shows a cancelled freeze as removed when both reads fail", async () => {
    const { result } = await mountWithFreeze();
    replies.streak = githubDown;
    replies.freeze = offline;

    await act(() => result.current.handleCancelFreeze());

    expect(result.current.freeze).toEqual(noFreeze);
    expect(result.current.freezeDates).toEqual([]);
    expect(result.current.data?.current).toBe(12);
    expect(result.current.cancelling).toBe(false);
    expect(vi.mocked(toast.error).mock.calls).toEqual([[REFRESH_ERROR]]);
  });

  it("still reports a freeze the server refused", async () => {
    const { result } = await mount();
    replies.mutation = json({ error: "Failed to apply freeze." }, 500);

    await act(() => result.current.handleApplyFreeze());

    expect(result.current.freeze).toEqual(noFreeze);
    expect(toast.success).not.toHaveBeenCalled();
    expect(vi.mocked(toast.error).mock.calls).toEqual([
      ["Failed to activate streak freeze."],
    ]);
  });

  it.each(["the save", "the re-read"])(
    "shows the new account when it is switched during %s",
    async (phase) => {
      const { result, rerender } = await mount();
      const other = { ...streak, current: 5 };
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));

      // Requests for the first account answer 12, for the second one 5.
      vi.mocked(fetch).mockImplementation(async (input, init) => {
        const url = String(input);
        if (init?.method) {
          if (phase === "the save") await held;
          return replies.mutation();
        }
        if (url.startsWith("/api/streak/freeze")) return json(activeFreeze)();
        if (!url.startsWith("/api/metrics/streak"))
          return json({ days: 365, total: 0, data: {} })();
        if (url.includes("accountId=2")) return json(other)();
        if (phase === "the re-read") await held;
        return json(streak)();
      });

      let applied: Promise<void> = Promise.resolve();
      act(() => {
        applied = result.current.handleApplyFreeze();
      });
      await settle();
      account.selected = "2";
      rerender();
      await settle();
      expect(result.current.data?.current).toBe(5);

      await act(async () => {
        release();
        await applied;
      });

      expect(result.current.data?.current).toBe(5);
      expect(result.current.freeze?.hasFreeze).toBe(true);
    }
  );

  it("does not draw a 0-day streak on the card", async () => {
    // Above 31, so a day in the calendar can't match.
    replies.streak = json({ ...streak, current: 47, longest: 88 });
    render(
      <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
        <StreakTracker />
      </NextIntlClientProvider>
    );
    await settle();
    expect(screen.getByTestId("streak-widget").textContent).toContain("47");

    replies.streak = githubDown;
    replies.freeze = json(activeFreeze);
    act(() => screen.getByTestId("streak-freeze-button").click());
    act(() => screen.getByText("Yes, Freeze").click());
    await settle();

    expect(screen.getByText("Freeze active today")).toBeTruthy();
    expect(screen.getByTestId("streak-widget").textContent).toContain("47");
  });
});
