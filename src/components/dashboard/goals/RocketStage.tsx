"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";

const load = early(() => import("./rockets").then((m) => m.createRockets));

/** The goals page's 3D object, for <PageHero stage>. */
export default function RocketStage() {
  useBitOnStage();
  return <PropStage load={load} />;
}
