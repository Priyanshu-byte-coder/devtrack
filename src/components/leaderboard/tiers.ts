"use client";

import { useSyncExternalStore } from "react";
import type { Tier } from "@/lib/gamification/scoring";

/**
 * The tier in focus, shared by the pyramid (outside React), the tier steps in
 * the hero and the board: `lit` is under the pointer, `picked` is the only
 * tier the board shows.
 */
interface TierFocus {
  lit: Tier | null;
  picked: Tier | null;
}

const NONE: TierFocus = { lit: null, picked: null };
export const RANKING_ID = "ranking";

let focus = NONE;
const listeners = new Set<() => void>();

function update(next: Partial<TierFocus>) {
  focus = { ...focus, ...next };
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export const getTierFocus = () => focus;

export const useTierFocus = () =>
  useSyncExternalStore(subscribe, getTierFocus, () => NONE);

export function lightTier(lit: Tier | null) {
  if (lit !== focus.lit) update({ lit });
}

/** Show one tier on the board and go there; the same tier again shows all. */
export function pickTier(tier: Tier | null) {
  const board = document.getElementById(RANKING_ID);
  if (!board) return;
  const picked = tier === focus.picked ? null : tier;
  update({ picked });
  if (!picked) return;
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  board.scrollIntoView({ behavior: reduced ? "auto" : "smooth" });
}

export const clearTier = () => update(NONE);
