import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import OnboardingTour, { TOUR_SEEN_KEY } from "@/components/OnboardingTour";
import en from "../../messages/en.json";

vi.mock("next/navigation", () => ({ usePathname: () => "/dashboard" }));

const steps = en.navigation.onboarding.steps;
const bit = () => document.querySelector(".tour-bit .bit-figure");
const blocks = () =>
  document.querySelectorAll(".driver-popover-progress-text i");
const lit = () =>
  document.querySelectorAll(".driver-popover-progress-text i[data-on]");

beforeEach(() => {
  vi.useFakeTimers();
  localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(() => Promise.resolve(new Response()))
  );
  // Reduced motion, so the steps change at once.
  vi.stubGlobal("matchMedia", () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
  }));
  // jsdom has no layout: give the one step target a size.
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(10, 10, 100, 100)
  );
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <div data-tour="stats" />
      <OnboardingTour />
    </NextIntlClientProvider>
  );
  act(() => void vi.advanceTimersByTime(1200));
});

afterEach(() => {
  fireEvent.keyUp(window, { key: "Escape" });
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("has Bit on the first and last step only, and a block per step", () => {
  expect(screen.getByText(steps.welcome.title)).toBeInTheDocument();
  expect(localStorage.getItem(TOUR_SEEN_KEY)).toBe("1");
  expect(blocks()).toHaveLength(3);
  expect(lit()).toHaveLength(1);
  expect(screen.getByRole("img", { name: "1 / 3" })).toBeInTheDocument();
  expect(bit()).toBeInTheDocument();

  const next = () =>
    act(() => {
      fireEvent.click(document.querySelector(".driver-popover-next-btn")!);
      vi.advanceTimersByTime(500);
    });
  next();
  expect(screen.getByText(steps.stats.title)).toBeInTheDocument();
  expect(lit()).toHaveLength(2);
  expect(bit()).not.toBeInTheDocument();

  next();
  expect(screen.getByText(steps.gameOn.title)).toBeInTheDocument();
  expect(lit()).toHaveLength(3);
  expect(bit()).toBeInTheDocument();

  next();
  expect(bit()).not.toBeInTheDocument();
});
