"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";

const load = early(() => import("./mind").then((m) => m.createMind));

/** The personality page's 3D object, for <PageHero stage>. */
export default function MindStage() {
  useBitOnStage();
  return <PropStage load={load} />;
}
