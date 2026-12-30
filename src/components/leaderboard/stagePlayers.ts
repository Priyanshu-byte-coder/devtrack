"use client";

import { useEffect } from "react";

export interface StagePlayer {
  username: string;
  avatarUrl: string;
  /** What they're ranked by, formatted. */
  value: string;
}

let players: StagePlayer[] = [];

/** The board's best players, read by the pyramid (outside React). */
export const getStagePlayers = () => players;

/** Puts the open board's best players on the pyramid once it has loaded. */
export default function StagePlayers({ top }: { top: StagePlayer[] }) {
  useEffect(() => {
    players = top;
    return () => void (players = []);
  }, [top]);
  return null;
}
