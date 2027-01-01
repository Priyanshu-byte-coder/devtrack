"use client";

import { useState } from "react";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import type { Tier } from "@/lib/gamification/scoring";
import { bestDay, dayLevel, formatDay, type ActiveDay } from "./days";
import type { WheelData } from "./stage/wheel";
import { gemArt, TIER_HEX, WHEEL_ROWS, WHEEL_WEEKS } from "./wheelArt";

const load = early(() => import("./stage/wheel").then((m) => m.createWheel));
const BLOCKS = WHEEL_ROWS * WHEEL_WEEKS;
/** Columns per day when there's less than a year to show. */
const WIDE = 2;

/** The rim's blocks, and which day each one belongs to. */
function rimOf(days: ActiveDay[]) {
  const year = days.slice(-BLOCKS);
  const max = Math.max(1, ...year.map((day) => day.count));
  const levels = year.map((day) => dayLevel(day.count, max));
  if (year.length === BLOCKS)
    return { levels, dayOf: (block: number) => year[block] };
  if (year.length === 0)
    return { levels: Array<number>(BLOCKS).fill(0), dayOf: () => undefined };
  const span = WIDE * WHEEL_ROWS;
  return {
    levels: levels.flatMap((level) => Array<number>(span).fill(level)),
    dayOf: (block: number) => year[Math.floor(block / span)],
  };
}

/**
 * A developer's own 3D object: their days as the rim of a wheel, their tier
 * on its hub. The line under it names the day pointed at, or the best one.
 */
export default function YearWheel({
  days,
  tier,
  unit,
}: {
  /** Empty when the developer keeps their activity private. */
  days: ActiveDay[];
  tier: Tier | null;
  /** What a day counts, in the singular. */
  unit: string;
}) {
  // He runs on the wheel.
  useBitOnStage();
  const [pointed, setPointed] = useState<ActiveDay | null>(null);
  const [data] = useState((): WheelData => {
    const { levels, dayOf } = rimOf(days);
    const color = tier ? TIER_HEX[tier] : "#22d8ff";
    return {
      levels,
      color,
      art: gemArt(color),
      running: true,
      onPoint: days.length
        ? (block) => setPointed(block === null ? null : (dayOf(block) ?? null))
        : undefined,
    };
  });
  const day = pointed ?? bestDay(days);

  return (
    <>
      <PropStage load={load} data={data} />
      {day && (
        <p className="pf-day" data-pointed={pointed ? "" : undefined}>
          <span>{pointed ? formatDay(day.date) : "Best day"}</span>
          <b>
            {day.count.toLocaleString("en-US")} {unit}
            {day.count === 1 ? "" : "s"}
          </b>
          {!pointed && <span>{formatDay(day.date)}</span>}
        </p>
      )}
    </>
  );
}
