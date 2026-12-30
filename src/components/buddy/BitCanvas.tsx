"use client";

import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import type { BitStage, BuddyPose } from "./bitStage";

/** Longest wait for a quiet moment; scenes send him home after 7 seconds. */
const PATIENCE_MS = 2500;

/** Calls `run` once the page has loaded and the browser has time for it. */
function whenQuiet(run: () => void) {
  const limit = window.setTimeout(run, PATIENCE_MS);
  let idle: number | undefined;
  const wait = () => {
    if ("requestIdleCallback" in window) idle = requestIdleCallback(run);
    else run();
  };
  if (document.readyState === "complete") wait();
  else window.addEventListener("load", wait, { once: true });
  return () => {
    window.clearTimeout(limit);
    window.removeEventListener("load", wait);
    if (idle !== undefined) cancelIdleCallback(idle);
  };
}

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
  // Nobody misses him while he's away, so then the page itself goes first.
  const [due, setDue] = useState(!away);

  useEffect(() => {
    if (due) return;
    if (away) return whenQuiet(() => setDue(true));
    setDue(true);
  }, [away, due]);

  useLayoutEffect(() => {
    latestAway.current = away;
    stage.current?.setAway(away);
  }, [away]);

  useEffect(() => {
    if (!due) return;
    let cancelled = false;
    import("./bitStage")
      .then(({ mountBit }) => {
        if (cancelled || !canvas.current) return;
        stage.current = mountBit(
          canvas.current,
          () => pose.current!,
          () => onReady(false)
        );
        stage.current.setAway(latestAway.current);
        onReady(true);
      })
      .catch(() => !cancelled && onReady(false));
    return () => {
      cancelled = true;
      stage.current?.dispose();
      stage.current = null;
    };
  }, [due, pose, onReady]);

  return <canvas ref={canvas} className="buddy-canvas" aria-hidden="true" />;
}
