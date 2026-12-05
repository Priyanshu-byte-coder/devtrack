import type { QuestCandidate, QuestId, QuestIntroKey } from "./types";

export const QUESTS_PER_BOARD = 3;

/** Work that unblocks other people first, raw volume last. */
const PRIORITY: QuestId[] = [
  "review-queue",
  "land-pr",
  "close-assigned",
  "oss-merge",
  "steady-commits",
  "warm-up",
  "first-review",
  "report-issue",
];

/** The board when the model isn't used: the top three by priority. */
export function pickTemplateQuests(
  candidates: QuestCandidate[]
): QuestCandidate[] {
  return [...candidates]
    .sort((a, b) => PRIORITY.indexOf(a.id) - PRIORITY.indexOf(b.id))
    .slice(0, QUESTS_PER_BOARD);
}

/** Which of Bit's canned lines opens a template board. */
export function templateIntroKey(quests: QuestCandidate[]): QuestIntroKey {
  const lead = quests[0]?.id;
  switch (lead) {
    case "review-queue":
      return "reviews";
    case "land-pr":
      return "landPr";
    case "close-assigned":
      return "issues";
    case "oss-merge":
      return "openSource";
    case "steady-commits":
      return "steady";
    case undefined:
      return "empty";
    default:
      return "fresh";
  }
}
