"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";

const load = () => import("./coin").then((m) => m.createCoin);

/** The coin that keeps the arcade running, for <PageHero stage>. */
export default function CoinStage({ supporters }: { supporters: string[] }) {
  useBitOnStage();
  return <PropStage load={load} data={supporters} />;
}
