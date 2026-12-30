"use client";

import PropStage from "@/components/nd/PropStage";
import type { MonumentData } from "./stage/monument";

const load = () => import("./stage/monument").then((m) => m.createMonument);

/** A top developers list's 3D object, for <PageHero stage>. */
export default function MonumentStage({ data }: { data: MonumentData }) {
  return <PropStage load={load} data={data} />;
}
