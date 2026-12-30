"use client";

import PropStage from "@/components/nd/PropStage";

const load = () => import("./stage/pyramid").then((m) => m.createPyramid);

/** The leaderboard's 3D object, for <PageHero stage>. */
export default function PyramidStage() {
  return <PropStage load={load} />;
}
