"use client";

import { useEffect } from "react";
import { bringBuddyHome, sendBuddyAway } from "./flight";

/** How long the corner stays empty if the page's scene never shows up. */
const PATIENCE_MS = 9000;

/**
 * For pages whose 3D scene has Bit in it, so there's only ever one of him:
 * his corner stays empty until the scene lets him go (bringBuddyHome) or has
 * scrolled away.
 */
export function useBitOnStage() {
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !document.documentElement.classList.contains("stage-on"))
      return;
    sendBuddyAway();
    const timer = window.setTimeout(() => {
      if (!document.querySelector(".nd-stage canvas[data-ready]"))
        bringBuddyHome();
    }, PATIENCE_MS);
    return () => {
      window.clearTimeout(timer);
      bringBuddyHome();
    };
  }, []);
}
