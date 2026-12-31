"use client";

import { useEffect } from "react";
import type { Tier } from "@/lib/gamification/scoring";

export interface StagePlayer {
  username: string;
  avatarUrl: string;
  tier: Tier | null;
  /** On the open board. Null when it isn't known. */
  rank: number | null;
  /** What they're ranked by, formatted. */
  value?: string;
  /** The signed-in visitor. */
  isYou?: boolean;
}

/** Who stands on the pyramid. */
export interface StageCast {
  /** Players in ranks 1 to 3. A filtered board may have empty places. */
  top: Array<StagePlayer & { rank: number }>;
  /** The best of every tier, further down. */
  crowd: StagePlayer[];
  /** Whoever the visitor looked up last. */
  guest: StagePlayer | null;
}

const EMPTY: StageCast = { top: [], crowd: [], guest: null };
let cast = EMPTY;

/** Read by the pyramid (outside React); a new object after every change. */
export const getStageCast = () => cast;

export function dropGuest(guest: StagePlayer) {
  cast = { ...cast, guest };
}

/** Puts the open board's players on the pyramid once it has loaded. */
export default function StagePlayers({
  top,
  crowd,
}: Pick<StageCast, "top" | "crowd">) {
  useEffect(() => {
    cast = { ...cast, top, crowd };
    return () => void (cast = EMPTY);
  }, [top, crowd]);
  return null;
}
