"use client";

import { useEffect } from "react";
import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import { setText } from "./said";

const load = early(() => import("./bubble").then((m) => m.createBubble));

/** Bit listening to what you type, for <PageHero stage>. */
export default function BubbleStage() {
  useBitOnStage();
  useEffect(() => () => setText(""), []);
  return <PropStage load={load} />;
}
