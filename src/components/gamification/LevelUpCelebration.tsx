"use client";

import { useCallback, useEffect, useState } from "react";
import { AnimatePresence } from "motion/react";
import { tierRank, type Tier } from "@/lib/gamification/scoring";
import LevelUpScreen from "./LevelUpScreen";

interface Seen {
  level: number | null;
  tier: Tier;
}

export type Celebration =
  | { kind: "tier"; from: Tier; to: Tier }
  | { kind: "level"; from: number; to: number };

/**
 * What changed since the last visit worth celebrating. A tier-up outranks a
 * level-up; nothing is celebrated on the very first visit.
 */
export function celebrationFor(
  previous: Seen | null,
  now: Seen
): Celebration | null {
  if (!previous) return null;
  if (tierRank(now.tier) > tierRank(previous.tier)) {
    return { kind: "tier", from: previous.tier, to: now.tier };
  }
  if (
    now.level !== null &&
    previous.level !== null &&
    now.level > previous.level
  ) {
    return { kind: "level", from: previous.level, to: now.level };
  }
  return null;
}

function storageKey(login: string) {
  return `devtrack:progress:${login.toLowerCase()}`;
}

/**
 * "LEVEL UP!" when the player's level or tier has gone up since this browser
 * last saw them. The last-seen values live in localStorage: it's a
 * per-browser nicety, and a missed celebration costs nothing.
 */
export default function LevelUpCelebration({
  login,
  level,
  tier,
}: {
  login: string;
  level: number | null;
  tier: Tier;
}) {
  const [celebration, setCelebration] = useState<Celebration | null>(null);

  useEffect(() => {
    let previous: Seen | null = null;
    try {
      const raw = window.localStorage.getItem(storageKey(login));
      if (raw) previous = JSON.parse(raw) as Seen;
    } catch {
      previous = null;
    }
    const found = celebrationFor(previous, { level, tier });
    try {
      window.localStorage.setItem(
        storageKey(login),
        JSON.stringify({ level, tier })
      );
    } catch {
      // Storage blocked: no celebration memory, which is fine.
    }
    if (found) setCelebration(found);
  }, [login, level, tier]);

  const close = useCallback(() => setCelebration(null), []);

  return (
    <AnimatePresence>
      {celebration && (
        <LevelUpScreen
          key="level-up"
          celebration={celebration}
          login={login}
          tier={tier}
          onClose={close}
        />
      )}
    </AnimatePresence>
  );
}
