"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import BitCanvas from "@/components/buddy/BitCanvas";
import type { BuddyPose } from "@/components/buddy/bitStage";
import { bringBuddyHome, sendBuddyAway } from "@/components/buddy/flight";
import PixelSprite from "@/components/buddy/PixelSprite";
import type { FrameName } from "@/components/buddy/sprites";

/**
 * Bit as the teacher, saying `children`. His corner of the screen is empty.
 * The flat Bit holds his place until the 3D one is there, and stays in
 * browsers that can't draw it.
 */
export default function Teacher({
  frame,
  children,
}: {
  frame: FrameName;
  children: ReactNode;
}) {
  const [stage, setStage] = useState(false);
  const [solid, setSolid] = useState(false);
  const pose = useRef<BuddyPose>({
    mode: "idle",
    facingLeft: false,
    talking: false,
    flownAt: 0,
  });

  useEffect(() => {
    sendBuddyAway();
    setStage(document.documentElement.classList.contains("stage-on"));
    return () => void bringBuddyHome();
  }, []);

  useEffect(() => {
    const busy = frame === "jump";
    Object.assign(pose.current, {
      mode: busy ? "jump" : "idle",
      talking: busy,
    });
  }, [frame]);

  return (
    <div className="tutor-bit">
      <span className="tutor-bit__figure">
        <span className={solid ? "invisible" : undefined}>
          <PixelSprite frame={frame} scale={6} />
        </span>
        {stage && <BitCanvas pose={pose} away={false} onReady={setSolid} />}
      </span>
      <div>{children}</div>
    </div>
  );
}
