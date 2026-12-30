"use client";

import { useEffect, type ReactNode } from "react";
import { bringBuddyHome, sendBuddyAway } from "@/components/buddy/flight";
import PixelSprite from "@/components/buddy/PixelSprite";
import type { FrameName } from "@/components/buddy/sprites";

/** Bit as the teacher, saying `children`. His corner of the screen is empty. */
export default function Teacher({
  frame,
  children,
}: {
  frame: FrameName;
  children: ReactNode;
}) {
  useEffect(() => {
    sendBuddyAway();
    return () => void bringBuddyHome();
  }, []);

  return (
    <div className="tutor-bit">
      <PixelSprite frame={frame} scale={6} />
      <div>{children}</div>
    </div>
  );
}
