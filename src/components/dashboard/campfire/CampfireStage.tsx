"use client";

import PropStage from "@/components/nd/PropStage";

const load = () => import("./campfire").then((m) => m.createCampfire);

/** The activity page's 3D object, for <PageHero stage>. */
export default function CampfireStage() {
  return <PropStage load={load} />;
}
