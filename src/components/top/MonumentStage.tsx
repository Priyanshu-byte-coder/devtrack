"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import type { MonumentData } from "./stage/monument";
import "@/components/leaderboard/leaderboard.css";

const load = early(() =>
  import("./stage/monument").then((m) => m.createMonument)
);

/** A top developers list's 3D object, for <PageHero stage>. */
export default function MonumentStage({ data }: { data: MonumentData }) {
  // Bit is in the scene, so not in the corner.
  useBitOnStage();
  return <PropStage load={load} data={data} />;
}
