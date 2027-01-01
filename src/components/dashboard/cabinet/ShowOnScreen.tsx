"use client";

import { useEffect } from "react";
import type { Tier } from "@/lib/gamification/scoring";
import { showOnScreen } from "./screen";

/** Sends numbers loaded on the server to the cabinet's screen. */
export default function ShowOnScreen({
  score,
  tier,
}: {
  score: number;
  tier: Tier;
}) {
  useEffect(() => showOnScreen({ score, tier }), [score, tier]);
  return null;
}
