import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { bringBuddyHome, getTrip } from "@/components/buddy/flight";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";

const scrollTo = (y: number) =>
  act(() => {
    window.scrollY = y;
    window.dispatchEvent(new Event("scroll"));
  });

beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  document.documentElement.classList.add("stage-on");
  document.body.innerHTML =
    '<div class="nd-stage"><canvas data-ready></canvas></div>';
  window.scrollY = 0;
});

afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.classList.remove("stage-on");
  document.body.innerHTML = "";
});

describe("useBitOnStage", () => {
  it("empties the corner again when the visitor scrolls back to the scene", () => {
    const { unmount } = renderHook(() => useBitOnStage());
    expect(getTrip().away).toBe(true);

    window.scrollY = window.innerHeight;
    bringBuddyHome();
    scrollTo(window.innerHeight * 0.5);
    expect(getTrip().away).toBe(false);

    scrollTo(0);
    expect(getTrip().away).toBe(true);

    unmount();
    expect(getTrip().away).toBe(false);
  });

  it("leaves him in the corner once a one-time scene has let him go", () => {
    renderHook(() => useBitOnStage({ once: true }));
    bringBuddyHome();
    scrollTo(0);
    expect(getTrip().away).toBe(false);
  });

  it("leaves him in the corner when the scene never showed up", () => {
    document.body.innerHTML = "";
    renderHook(() => useBitOnStage());
    bringBuddyHome();
    scrollTo(0);
    expect(getTrip().away).toBe(false);
  });
});
