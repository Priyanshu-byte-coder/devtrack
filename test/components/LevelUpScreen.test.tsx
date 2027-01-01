import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { LazyMotion, domAnimation } from "motion/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import LevelUpScreen from "@/components/gamification/LevelUpScreen";
import en from "../../messages/en.json";

const onClose = vi.fn();
const wait = (ms: number) => act(() => void vi.advanceTimersByTime(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }));
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <LazyMotion features={domAnimation} strict>
        <LevelUpScreen
          celebration={{ kind: "tier", from: "silver", to: "gold" }}
          login="octocat"
          tier="gold"
          onClose={onClose}
        />
      </LazyMotion>
    </NextIntlClientProvider>
  );
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  onClose.mockClear();
});

it("goes away by itself", () => {
  wait(9_900);
  expect(onClose).not.toHaveBeenCalled();
  wait(200);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("waits while a button has the focus", () => {
  const share = screen.getByRole("link", { name: "Share my card" });
  act(() => share.focus());
  wait(60_000);
  expect(onClose).not.toHaveBeenCalled();
  act(() => share.blur());
  wait(10_000);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("waits while the pointer is over the buttons", () => {
  const actions = screen.getByRole("link", {
    name: "Share my card",
  }).parentElement!;
  fireEvent.pointerEnter(actions);
  wait(60_000);
  expect(onClose).not.toHaveBeenCalled();
  fireEvent.pointerLeave(actions);
  wait(10_000);
  expect(onClose).toHaveBeenCalledTimes(1);
});

it("keeps waiting for the focus when the pointer only passes by", () => {
  const share = screen.getByRole("link", { name: "Share my card" });
  act(() => share.focus());
  fireEvent.pointerEnter(share.parentElement!);
  fireEvent.pointerLeave(share.parentElement!);
  wait(60_000);
  expect(onClose).not.toHaveBeenCalled();
});

it("keeps waiting for the pointer when the focus moves on to Close", () => {
  const readme = screen.getByRole("link", { name: "Add to README" });
  fireEvent.pointerEnter(readme.parentElement!);
  act(() => readme.focus());
  act(() => screen.getByRole("button").focus());
  wait(60_000);
  expect(onClose).not.toHaveBeenCalled();
});

it("keeps waiting when the focus goes from one button to the other", () => {
  act(() => screen.getByRole("link", { name: "Share my card" }).focus());
  act(() => screen.getByRole("link", { name: "Add to README" }).focus());
  wait(60_000);
  expect(onClose).not.toHaveBeenCalled();
});
