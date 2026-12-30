"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { BuddyPose } from "./bitStage";

/** Bit in 3D. Calls `onReady(false)` when this browser can't draw him. */
export default function BitCanvas({
  pose,
  onReady,
}: {
  pose: RefObject<BuddyPose>;
  onReady: (ready: boolean) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    let cancelled = false;
    let dispose: (() => void) | undefined;
    import("./bitStage")
      .then(({ mountBit }) => {
        if (cancelled || !canvas.current) return;
        dispose = mountBit(
          canvas.current,
          () => pose.current!,
          () => onReady(false)
        );
        onReady(true);
      })
      .catch(() => !cancelled && onReady(false));
    return () => {
      cancelled = true;
      dispose?.();
    };
  }, [pose, onReady]);

  return <canvas ref={canvas} className="buddy-canvas" aria-hidden="true" />;
}
