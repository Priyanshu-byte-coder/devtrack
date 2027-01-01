import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { LazyMotion, domAnimation } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTrip } from "@/components/buddy/flight";
import LevelUpCelebration from "@/components/gamification/LevelUpCelebration";
import type { Tier } from "@/lib/gamification/scoring";
import en from "../../messages/en.json";

const KEY = "devtrack:progress:octocat";

function show(now: { level: number | null; tier: Tier }) {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <LazyMotion features={domAnimation} strict>
        <button type="button">Before</button>
        <LevelUpCelebration login="Octocat" {...now} />
      </LazyMotion>
    </NextIntlClientProvider>
  );
}

const lastSeen = (level: number, tier: Tier) =>
  localStorage.setItem(KEY, JSON.stringify({ level, tier }));

describe("LevelUpCelebration", () => {
  beforeEach(() => {
    localStorage.clear();
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: false,
      media: query,
      addEventListener() {},
      removeEventListener() {},
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it("stays away on the first visit and remembers what it saw", () => {
    show({ level: 4, tier: "silver" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(KEY)!)).toEqual({
      level: 4,
      tier: "silver",
    });
  });

  it("celebrates a new tier, with links to the card and the badges", () => {
    lastSeen(9, "silver");
    show({ level: 9, tier: "gold" });

    const dialog = screen.getByRole("dialog", {
      name: "You reached Gold tier",
    });
    expect(dialog).toHaveAttribute("data-tier", "gold");
    expect(dialog).toHaveTextContent("Tier up!");
    expect(dialog).toHaveFocus();
    expect(screen.getByRole("link", { name: "Share my card" })).toHaveAttribute(
      "href",
      "/u/octocat#share"
    );
    expect(screen.getByRole("link", { name: "Add to README" })).toHaveAttribute(
      "href",
      "/u/octocat#readme-badges"
    );
  });

  it("celebrates a new level and says where it came from", () => {
    lastSeen(9, "gold");
    show({ level: 11, tier: "gold" });
    const dialog = screen.getByRole("dialog", {
      name: "You reached level 11",
    });
    expect(dialog).toHaveTextContent("LV 9 → LV 11");
  });

  it.each([
    ["Escape", () => fireEvent.keyDown(window, { key: "Escape" })],
    [
      "the close button",
      () => fireEvent.click(screen.getByRole("button", { name: "Close" })),
    ],
    [
      "a click beside the buttons",
      () => fireEvent.click(screen.getByRole("dialog")),
    ],
    [
      "moving the focus on",
      () => act(() => screen.getByRole("button", { name: "Before" }).focus()),
    ],
  ])("closes on %s", async (_, close) => {
    lastSeen(9, "silver");
    show({ level: 9, tier: "gold" });
    close();
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument()
    );
  });

  it("borrows Bit from his corner and sends him back", async () => {
    lastSeen(9, "silver");
    show({ level: 9, tier: "gold" });
    expect(getTrip().away).toBe(true);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() => expect(getTrip().away).toBe(false));
  });
});
