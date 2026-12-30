"use client";

import { useEffect } from "react";
import { bringBuddyHome, sendBuddyAway } from "@/components/buddy/flight";
import PropStage from "@/components/nd/PropStage";

const load = () => import("./stage/pyramid").then((m) => m.createPyramid);
/** How long Bit's corner stays empty if the pyramid never shows up. */
const PATIENCE_MS = 9000;

/** The leaderboard's 3D object, for <PageHero stage>. */
export default function PyramidStage() {
  // Bit climbs the pyramid before he takes his place in the corner.
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (still || !document.documentElement.classList.contains("stage-on"))
      return;
    sendBuddyAway();
    const timer = window.setTimeout(() => {
      if (!document.querySelector(".lb-hero canvas[data-ready]"))
        bringBuddyHome();
    }, PATIENCE_MS);
    return () => {
      window.clearTimeout(timer);
      bringBuddyHome();
    };
  }, []);

  return <PropStage load={load} />;
}
