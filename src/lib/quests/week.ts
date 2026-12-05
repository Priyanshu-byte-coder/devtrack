const DAY_MS = 86_400_000;

export interface QuestWeek {
  /** "2026-W49" */
  key: string;
  number: number;
  /** Monday 00:00 UTC */
  start: Date;
  /** Sunday as YYYY-MM-DD; goals turn that into 23:59:59.999 UTC. */
  deadline: string;
}

/** The ISO week (Monday to Sunday, UTC) that contains `date`. */
export function questWeek(date: Date): QuestWeek {
  const start = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate())
  );
  start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));

  // ISO year and week come from the week's Thursday.
  const thursday = new Date(start.getTime() + 3 * DAY_MS);
  const isoYear = thursday.getUTCFullYear();
  const firstThursday = new Date(Date.UTC(isoYear, 0, 4));
  firstThursday.setUTCDate(
    firstThursday.getUTCDate() - ((firstThursday.getUTCDay() + 6) % 7) + 3
  );
  const number =
    1 +
    Math.round((thursday.getTime() - firstThursday.getTime()) / (7 * DAY_MS));

  return {
    key: `${isoYear}-W${String(number).padStart(2, "0")}`,
    number,
    start,
    deadline: new Date(start.getTime() + 6 * DAY_MS).toISOString().slice(0, 10),
  };
}

export function previousQuestWeek(week: QuestWeek): QuestWeek {
  return questWeek(new Date(week.start.getTime() - DAY_MS));
}
