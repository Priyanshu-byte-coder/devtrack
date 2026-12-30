"use client";

import { useBitOnStage } from "@/components/buddy/useBitOnStage";
import PropStage from "@/components/nd/PropStage";
import { blankYear } from "./show/blankYear";
import { setShow } from "./show/showState";

/** The recap's opening scene, for <PageHero stage>: the year in big figures. */
export default function YearStage({ year }: { year: number }) {
  useBitOnStage();
  const load = async () => {
    const [{ createShow }, { createScenes }] = await Promise.all([
      import("./show/stage"),
      import("./show/scenes"),
    ]);
    // Nothing in the opening scene is named, so the words don't matter.
    const words = {
      month: String,
      weekday: String,
      hour: String,
      number: String,
    };
    setShow({
      id: "intro",
      scenes: createScenes(blankYear(year), words),
      foot: 0,
    });
    return createShow;
  };
  return <PropStage load={load} />;
}
