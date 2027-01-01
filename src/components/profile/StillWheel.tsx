"use client";

import { useState } from "react";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import type { WheelData } from "./stage/wheel";
import { questionArt, targetArt, WHEEL_ROWS, WHEEL_WEEKS } from "./wheelArt";

const load = early(() => import("./stage/wheel").then((m) => m.createWheel));

/** Fills the rim clockwise from the top, like a gauge. */
function gauge(fraction: number) {
  const lit = Math.round(fraction * WHEEL_WEEKS);
  return Array.from({ length: WHEEL_WEEKS * WHEEL_ROWS }, (_, block) => {
    const week = Math.floor(block / WHEEL_ROWS);
    const step = (WHEEL_WEEKS / 4 - week + WHEEL_WEEKS) % WHEEL_WEEKS;
    return step < lit ? 3 : 0;
  });
}

/**
 * The profile's wheel standing still, with Bit on top of it: empty behind a
 * "?" for a page that isn't there, or filled as far as a goal has come.
 */
export default function StillWheel({ progress }: { progress?: number }) {
  useBitOnStage();
  const [data] = useState((): WheelData => ({
    levels: gauge(progress ?? 0),
    color: progress === undefined ? "#4b86ff" : "#ffbe2e",
    art: progress === undefined ? questionArt : targetArt,
    running: false,
  }));
  return <PropStage load={load} data={data} />;
}
