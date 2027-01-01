import { createSceneStore } from "@/components/dashboard/stage/sceneStore";

/** One goal as the launch pad and the page's top show it. */
export interface GoalRocket {
  id: string;
  title: string;
  current: number;
  target: number;
}

/** Filled by GoalTracker. */
export const goalScene = createSceneStore<GoalRocket[]>();

const TONES = ["#ff4f6d", "#ffbe2e", "#22d8ff", "#b061ff", "#ff7a2b"];

/** A goal has the same colour in the list and on the launch pad. */
export const goalTone = (index: number) => TONES[index % TONES.length];
