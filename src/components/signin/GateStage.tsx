"use client";

import { useEffect } from "react";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import { setDoor } from "./door";

const load = early(() => import("./gate").then((m) => m.createGate));

/** The gate into the game, for <PageHero stage>. */
export default function GateStage() {
  useBitOnStage();
  useEffect(() => () => setDoor("ajar"), []);
  return <PropStage load={load} />;
}
