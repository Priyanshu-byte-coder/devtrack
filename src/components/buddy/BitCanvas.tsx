"use client";

import { useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { early } from "@/components/nd/stage/early";
import { reportStageError } from "@/components/nd/stage/reportStageError";
import { pageStageSettled } from "@/components/nd/stage/turn";
import type { BitStage, BuddyPose } from "./bitStage";

const loadBit = early(() => import("./bitStage"));

/** Bit in 3D. Calls `onReady(false)` when this browser can't draw him. */
export default function BitCanvas({
  pose,
  away,
  onReady,
}: {
  pose: RefObject<BuddyPose>;
  /** He's in the page's own scene, and this canvas is hidden. */
  away: boolean;
  onReady: (ready: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<BitStage | null>(null);
  const latestAway = useRef(away);

  useLayoutEffect(() => {
    latestAway.current = away;
    stage.current?.setAway(away);
  }, [away]);

  useEffect(() => {
    let cancelled = false;
    // Downloaded right away, but the page's own scene is built first.
    Promise.all([loadBit(), pageStageSettled()])
      .then(([{ mountBit }]) => {
        if (cancelled || !canvas.current) return;
        stage.current = mountBit(
          canvas.current,
          () => pose.current!,
          () => onReady(false)
        );
        stage.current.setAway(latestAway.current);
        onReady(true);
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        reportStageError("bit", error);
        onReady(false);
      });
    return () => {
      cancelled = true;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [pose, onReady]);

  return <canvas ref={canvas} className="buddy-canvas" aria-hidden="true" />;
}
