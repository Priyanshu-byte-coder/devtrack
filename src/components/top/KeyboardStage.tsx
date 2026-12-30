"use client";

import PropStage from "@/components/nd/PropStage";
import type { KeyboardData } from "./stage/keyboard";

const load = () => import("./stage/keyboard").then((m) => m.createKeyboard);

/** The top developers hub's 3D object, for <PageHero stage>. */
export default function KeyboardStage(data: KeyboardData) {
  return <PropStage load={load} data={data} />;
}
