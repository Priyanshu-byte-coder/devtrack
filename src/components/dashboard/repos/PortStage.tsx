"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";

const load = () => import("./port").then((m) => m.createPort);

/** The repositories page's 3D object, for <PageHero stage>. */
export default function PortStage() {
  useBitOnStage();
  return <PropStage load={load} />;
}
