"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";

const load = early(() => import("./stage/book").then((m) => m.createBook));

/** The guides' 3D object, for <PageHero stage>: one spread per guide. */
export default function BookStage({ slugs }: { slugs: string[] }) {
  // Bit is in the scene, so not in the corner.
  useBitOnStage();
  return <PropStage load={load} data={slugs} />;
}
