"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";

const load = early(() =>
  import("./stage/pyramid").then((m) => m.createPyramid)
);

/** The leaderboard's 3D object, for <PageHero stage>. */
export default function PyramidStage() {
  // Bit climbs the pyramid before he takes his place in the corner.
  // He flips down to the corner from the pyramid and stays there.
  useBitOnStage({ once: true });
  return <PropStage load={load} />;
}
