import type { JobRow } from "./types";

/**
 * The scheduled jobs that record their runs in cron_jobs. `lateAfterHours` is
 * the longest gap in .github/workflows/hourly-jobs.yml plus slack, because
 * GitHub starts scheduled runs late.
 */
export const JOBS = [
  {
    name: "leaderboard-refresh",
    label: "Leaderboard refresh",
    does: "Rebuilds the saved leaderboards",
    schedule: "5 times a day",
    lateAfterHours: 14,
  },
  {
    name: "gamification",
    label: "Ranks and XP",
    does: "Saves daily ranks, XP and season results",
    schedule: "Daily, 00:37 UTC",
    lateAfterHours: 30,
  },
  {
    name: "goals-sync",
    label: "Goals sync",
    does: "Updates goal progress",
    schedule: "4 times a day",
    lateAfterHours: 10,
  },
  {
    name: "open-source",
    label: "Open source",
    does: "Finds merged PRs in popular repositories",
    schedule: "Daily, 00:37 UTC",
    lateAfterHours: 30,
  },
] as const;

export type JobState = "ok" | "running" | "unfinished" | "late" | "never";

export const JOB_STATE_LABEL: Record<JobState, string> = {
  ok: "On time",
  running: "Running",
  unfinished: "Unfinished",
  late: "Late",
  never: "Never ran",
};

export function jobStates(rows: readonly JobRow[], now = Date.now()) {
  return JOBS.map((job) => {
    const row = rows.find(({ name }) => name === job.name);
    let state: JobState = "ok";
    if (!row) state = "never";
    else if (row.running) state = "running";
    else if (now - Date.parse(row.updated_at) > job.lateAfterHours * 3_600_000)
      state = "late";
    // Stopped by the host, or more work is waiting for the next call.
    else if (row.stopped || row.unfinished) state = "unfinished";
    return { ...job, updatedAt: row?.updated_at ?? null, state };
  });
}

export const needsAttention = (state: JobState) =>
  state === "late" || state === "never";
