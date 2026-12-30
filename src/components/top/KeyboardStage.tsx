"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import type { KeyboardData } from "./stage/keyboard";
import "./top.css";

const load = () => import("./stage/keyboard").then((m) => m.createKeyboard);

/** The top developers hub's 3D object, for <PageHero stage>. */
export default function KeyboardStage(data: KeyboardData) {
  // Bit is in the scene, so not in the corner.
  useBitOnStage();
  return <PropStage load={load} data={data} />;
}
