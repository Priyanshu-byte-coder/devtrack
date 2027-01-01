"use client";

import { useEffect } from "react";
import { bringBuddyHome, getTrip, sendBuddyAway } from "./flight";

/** How long the corner stays empty if the page's scene never shows up. */
const PATIENCE_MS = 9000;

/**
 * For pages whose 3D scene has Bit in it, so there's only ever one of him:
 * his corner stays empty until the scene lets him go (bringBuddyHome) or has
 * scrolled away. Back at the top he's in the scene again, so the corner
 * empties once more; with `once` the scene lets him go for good.
 */
export function useBitOnStage({ once = false }: { once?: boolean } = {}) {
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !document.documentElement.classList.contains("stage-on"))
      return;
    const sceneReady = () =>
      document.querySelector(".nd-stage canvas[data-ready]") !== null;
    sendBuddyAway();
    // More than once: he may be sent back here from the page (top/stage/guide).
    const timer = window.setInterval(() => {
      if (!sceneReady() && !getTrip().borrowed) bringBuddyHome();
    }, PATIENCE_MS);
    const onScroll = () => {
      // Well above where he comes home (Buddy.tsx), so he doesn't flicker.
      if (
        !getTrip().away &&
        window.scrollY < window.innerHeight * 0.4 &&
        sceneReady()
      )
        sendBuddyAway();
    };
    if (!once) window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("scroll", onScroll);
      bringBuddyHome();
    };
  }, [once]);
}
