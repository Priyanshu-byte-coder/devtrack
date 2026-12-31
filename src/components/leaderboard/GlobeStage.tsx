"use client";

import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import type { GlobeCountry } from "./stage/globe";

const load = early(() => import("./stage/globe").then((m) => m.createGlobe));

/** Top places' 3D object, for <PageHero stage>. */
export default function GlobeStage({
  countries,
}: {
  countries: GlobeCountry[];
}) {
  return <PropStage load={load} data={countries} />;
}
