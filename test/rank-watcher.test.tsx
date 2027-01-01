import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const router = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
vi.mock("@/components/Link", () => ({
  default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props} />
  ),
}));

import RankWatcher, {
  ASK_AFTER,
  ASK_AGAIN_AFTER,
} from "@/components/gamification/RankWatcher";

const ask = vi.fn();
let hidden = false;

const answers = (state: string) =>
  ask.mockImplementation(async () => Response.json({ state }));
const pass = (seconds: number) =>
  act(() => vi.advanceTimersByTimeAsync(seconds * 1000));
const setHidden = (next: boolean) => {
  hidden = next;
  act(() => void document.dispatchEvent(new Event("visibilitychange")));
};
const title = () => screen.getByRole("heading").textContent;

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("fetch", ask);
  hidden = false;
  vi.spyOn(document, "hidden", "get").mockImplementation(() => hidden);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  ask.mockReset();
  router.refresh.mockReset();
});

describe("RankWatcher", () => {
  it("refreshes the page once when the rank is ready, then stops asking", async () => {
    answers("pending");
    render(<RankWatcher board="month" start="counting" />);
    expect(title()).toBe("Counting your year");

    await pass(3);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(ask.mock.calls[0][0]).toBe("/api/leaderboard/me?board=month");
    expect(router.refresh).not.toHaveBeenCalled();

    answers("ready");
    await pass(3);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    expect(title()).toBe("Your rank is in");

    await pass(600);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(router.refresh).toHaveBeenCalledTimes(1);
    // The refreshed page would have replaced it; it did not, so it says so.
    expect(title()).toBe("Your rank isn't ready yet");
  });

  it("asks a fixed number of times and ends in a clear message", async () => {
    answers("pending");
    render(<RankWatcher board="all" start="counting" />);

    await pass(3600);

    expect(ask).toHaveBeenCalledTimes(ASK_AFTER.length);
    expect(screen.getByRole("status")).toHaveTextContent(
      "Your rank isn't ready yet"
    );

    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    expect(title()).toBe("Counting your year");
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(
      ASK_AFTER.length + ASK_AGAIN_AFTER.length
    );
    expect(title()).toBe("Your rank isn't ready yet");
  });

  it("keeps to the same count when every request fails", async () => {
    ask.mockRejectedValue(new Error("offline"));
    render(<RankWatcher board="all" start="counting" />);
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(ASK_AFTER.length);
    expect(title()).toBe("Your rank isn't ready yet");
  });

  it("asks nothing while the tab is hidden, and goes on when it is back", async () => {
    answers("pending");
    render(<RankWatcher board="all" start="counting" />);
    await pass(3);

    setHidden(true);
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(title()).toBe("Counting your year");

    setHidden(false);
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(ASK_AFTER.length);
  });

  it("drops the answer of a question the hidden tab cancelled", async () => {
    let signal: AbortSignal | undefined;
    ask.mockImplementation(
      (_url: string, init: RequestInit) =>
        new Promise((_resolve, reject) => {
          signal = init.signal ?? undefined;
          signal?.addEventListener("abort", () => reject(new Error("abort")));
        })
    );
    render(<RankWatcher board="all" start="counting" />);
    await pass(3);
    setHidden(true);
    expect(signal?.aborted).toBe(true);
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("stops when it leaves the page", async () => {
    answers("pending");
    const { unmount } = render(<RankWatcher board="all" start="counting" />);
    await pass(3);
    unmount();
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("points a private player to Settings", async () => {
    answers("private");
    render(<RankWatcher board="all" start="counting" />);
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(1);
    expect(title()).toBe("Your profile is private");
    expect(screen.getByRole("link", { name: "Open Settings" })).toHaveAttribute(
      "href",
      "/dashboard/settings#settings-leaderboard"
    );
  });

  it("stops when the player has signed out", async () => {
    ask.mockResolvedValue(new Response("{}", { status: 401 }));
    render(<RankWatcher board="all" start="counting" />);
    await pass(3600);
    expect(ask).toHaveBeenCalledTimes(1);
  });

  it("does not ask for someone who joined long ago until they press the button", async () => {
    answers("ready");
    render(<RankWatcher board="all" start="late" />);
    await pass(3600);
    expect(ask).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Check again" }));
    await pass(0);
    expect(router.refresh).toHaveBeenCalledTimes(1);
  });
});
