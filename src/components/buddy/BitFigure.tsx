"use client";

import { useEffect, useRef, useState } from "react";
import BitCanvas from "./BitCanvas";
import type { BuddyPose } from "./bitStage";
import { borrowBuddy } from "./flight";
import PixelSprite from "./PixelSprite";

/** One hop, as long as the `bit-hop` animation. */
const HOP_MS = 420;
const HOP_EVERY_MS = 1300;

/**
 * Bit on something that floats over the page, `--bit` tall (overlays.css).
 * His corner is empty meanwhile. The flat Bit holds his place until the 3D
 * one is there, and stays in browsers that can't draw it.
 */
export default function BitFigure({ cheer = false }: { cheer?: boolean }) {
  const [stage, setStage] = useState(false);
  const [solid, setSolid] = useState(false);
  const [hopping, setHopping] = useState(false);
  const pose = useRef<BuddyPose>({
    mode: "idle",
    facingLeft: false,
    talking: false,
    flownAt: 0,
  });

  useEffect(() => {
    setStage(document.documentElement.classList.contains("stage-on"));
    return borrowBuddy();
  }, []);

  useEffect(() => {
    if (!cheer) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let landing: number | undefined;
    const hop = () => {
      pose.current.mode = "jump";
      setHopping(true);
      landing = window.setTimeout(() => {
        pose.current.mode = "idle";
        setHopping(false);
      }, HOP_MS);
    };
    const timer = window.setInterval(hop, HOP_EVERY_MS);
    return () => {
      window.clearInterval(timer);
      window.clearTimeout(landing);
    };
  }, [cheer]);

  return (
    <span
      className="bit-figure"
      data-hop={hopping ? "" : undefined}
      aria-hidden="true"
    >
      <span className={`block h-full ${solid ? "invisible" : ""}`}>
        <PixelSprite frame={hopping ? "jump" : "idle"} />
      </span>
      {stage && <BitCanvas pose={pose} away={false} onReady={setSolid} />}
    </span>
  );
}
