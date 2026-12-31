"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { early } from "@/components/nd/stage/early";
import type { Fight } from "./stage/towers";

const load = early(() => import("./stage/towers").then((m) => m.createTowers));

/** The two towers, for `.cmp-hero`. Without a fight they follow the form. */
export default function TowersStage({ fight }: { fight?: Fight }) {
  useBitOnStage();
  return <PropStage<Fight | undefined> load={load} data={fight} />;
}
