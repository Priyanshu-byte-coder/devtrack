"use client";

import { useEffect } from "react";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import type { FlagData } from "./flag";
import { setFlag } from "./raise";

const load = early(() => import("./flag").then((m) => m.createFlag));

/** The player's own flag, for <PageHero stage>. */
export default function FlagStage(data: FlagData) {
  useBitOnStage();
  useEffect(() => () => setFlag("low"), []);
  return <PropStage load={load} data={data} />;
}
