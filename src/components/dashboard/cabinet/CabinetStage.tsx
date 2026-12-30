"use client";

import PropStage from "@/components/nd/PropStage";

const load = () => import("./cabinet").then((m) => m.createCabinet);

/** The dashboard's 3D object, for <PageHero stage>. */
export default function CabinetStage() {
  return <PropStage load={load} />;
}
