import { createSceneStore } from "@/components/dashboard/stage/sceneStore";
import type { PersonalityReport } from "@/lib/personality-analysis";

export const TRAITS = [
  { key: "nightOwl", color: "#b061ff" },
  { key: "sprintEnergy", color: "#ffbe2e" },
  { key: "collaboration", color: "#22d8ff" },
  { key: "perfectionism", color: "#ff4fa8" },
  { key: "consistency", color: "#ff7a2b" },
] as const;

/**
 * The personality dimensions as five 0-100 scores, in the order of TRAITS.
 * Categorical dimensions (working style, commit pattern, collaboration style)
 * are mapped to a representative intensity.
 */
export function traitScores(report: PersonalityReport): number[] {
  const nightOwl =
    report.workingStyle === "Night Owl"
      ? Math.max(report.nightCommitPct, 60)
      : report.workingStyle === "Early Bird"
        ? 100 - Math.max(report.morningCommitPct, 60)
        : 50;
  const collaboration =
    report.collaborationStyle === "Open Source Hero"
      ? 90
      : report.collaborationStyle === "Team Player"
        ? 60
        : 25;
  return [
    nightOwl,
    report.commitPattern === "Sprinter" ? 80 : 35,
    collaboration,
    report.perfectionismScore,
    report.commitPattern === "Marathoner" ? 80 : 45,
  ];
}

/** What goes on in Bit's head: the scores, "thinking", or nothing yet. */
export const mindScene = createSceneStore<number[] | "thinking">();
