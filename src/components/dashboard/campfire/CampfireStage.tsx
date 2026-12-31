"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";

const load = early(() => import("./campfire").then((m) => m.createCampfire));

/** The activity page's 3D object, for <PageHero stage>. */
export default function CampfireStage() {
  useBitOnStage();
  return <PropStage load={load} />;
}
