import type { JobRow } from "./types";

/**
 * The scheduled jobs that record their runs in cron_jobs.
 *
 * `lateAfterHours` is the longest gap between runs in
 * .github/workflows/hourly-jobs.yml plus slack, because GitHub starts
 * scheduled runs late. `doneWithinHours` is how long the work itself may take:
 * longer for jobs that carry on where the last run stopped.
 */
export const JOBS = [
  {
    name: "leaderboard-refresh",
    label: "Leaderboard refresh",
    does: "Rebuilds the saved leaderboards",
    schedule: "5 times a day",
    lateAfterHours: 14,
    doneWithinHours: 26,
  },
  {
    name: "gamification",
    label: "Ranks and XP",
    does: "Saves daily ranks, XP and season results",
    schedule: "Daily, 00:37 UTC",
    lateAfterHours: 30,
    doneWithinHours: 30,
  },
  {
    name: "goals-sync",
    label: "Goals sync",
    does: "Updates goal progress",
    schedule: "4 times a day",
    lateAfterHours: 10,
    doneWithinHours: 26,
  },
  {
    name: "open-source",
    label: "Open source",
    does: "Finds merged PRs in popular repositories",
    schedule: "Daily, 00:37 UTC",
    lateAfterHours: 30,
    // GitHub's search limit spreads one pass over all members across days.
    doneWithinHours: 10 * 24,
  },
  {
    name: "weekly-webhooks",
    label: "Weekly webhooks",
    does: "Posts weekly summaries to members' webhooks",
    schedule: "Daily, 00:37 UTC",
    lateAfterHours: 30,
    doneWithinHours: 30,
  },
] as const;

export type JobState =
  "ok" | "running" | "unfinished" | "failed" | "late" | "never";

export const JOB_STATE_LABEL: Record<JobState, string> = {
  ok: "On time",
  running: "Running",
  unfinished: "Unfinished",
  failed: "Failed",
  late: "Late",
  never: "Never ran",
};

/**
 * - `failed`: the last run crashed or was cut off.
 * - `late`: no run for too long, or runs that never get the work done.
 * - `unfinished`: work is left for the next run, which is normal.
 */
export function jobStates(rows: readonly JobRow[], now = Date.now()) {
  const olderThan = (at: string, hours: number) =>
    now - Date.parse(at) > hours * 3_600_000;

  return JOBS.map((job) => {
    const row = rows.find(({ name }) => name === job.name);
    // Saved ranks are proof for the job that saves them. Before the first
    // recorded success there is only the last activity to go by.
    const doneAt = row && (row.saved_on ?? row.succeeded_at ?? row.updated_at);
    let state: JobState = "ok";
    if (!row || !doneAt) state = "never";
    else if (row.running) state = "running";
    else if (row.stopped) state = "failed";
    else if (
      olderThan(row.updated_at, job.lateAfterHours) ||
      olderThan(doneAt, job.doneWithinHours)
    )
      state = "late";
    else if (row.unfinished) state = "unfinished";
    return {
      ...job,
      /** Last start or stop, whatever the result. */
      updatedAt: row?.updated_at ?? null,
      /** Last run that finished its work; null until one is recorded. */
      succeededAt: row?.succeeded_at ?? null,
      state,
    };
  });
}

export const needsAttention = (state: JobState) =>
  state === "failed" || state === "late" || state === "never";
