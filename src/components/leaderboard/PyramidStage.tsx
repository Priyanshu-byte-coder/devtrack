"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";

const load = () => import("./stage/pyramid").then((m) => m.createPyramid);

/** The leaderboard's 3D object, for <PageHero stage>. */
export default function PyramidStage() {
  // Bit climbs the pyramid before he takes his place in the corner.
  useBitOnStage();
  return <PropStage load={load} />;
}
