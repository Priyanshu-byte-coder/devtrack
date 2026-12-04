import type { WeeklyMetrics } from "@/lib/anthropic";

const REPO_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;
const ACCOUNT_ID = /^(combined|[0-9]{1,20})$/;

function nonNegativeInt(value: unknown, max: number): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 0 &&
    value <= max
  );
}

function countPair(
  value: unknown,
  first: string,
  second: string
): { first: number; second: number } | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (
    !nonNegativeInt(record[first], 1_000_000) ||
    !nonNegativeInt(record[second], 1_000_000)
  ) {
    return null;
  }
  return { first: record[first], second: record[second] };
}

/**
 * The weekly AI route only accepts the account the metrics endpoint already
 * knows how to load. Anything else is ignored rather than forwarded.
 */
export function parseWeeklyAccountId(
  value: unknown
): string | null | "invalid" {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || !ACCOUNT_ID.test(value)) return "invalid";
  return value;
}

/**
 * Turns the weekly-summary payload into the metrics sent to the model.
 * Commit delta and trend are recomputed from the two week totals so a stale
 * or hand-edited field cannot disagree with the counts.
 * A repository name that is not an owner/name is dropped, not forwarded.
 */
export function weeklyMetricsFromSummary(data: unknown): WeeklyMetrics | null {
  if (!data || typeof data !== "object") return null;
  const body = data as Record<string, unknown>;

  if (!body.commits || typeof body.commits !== "object") return null;
  const commits = body.commits as Record<string, unknown>;
  if (
    !nonNegativeInt(commits.current, 1_000_000) ||
    !nonNegativeInt(commits.previous, 1_000_000)
  ) {
    return null;
  }
  const delta = commits.current - commits.previous;

  if (!body.prs || typeof body.prs !== "object") return null;
  const prs = body.prs as Record<string, unknown>;
  const prsThisWeek = countPair(prs.thisWeek, "opened", "merged");
  const prsLastWeek = countPair(prs.lastWeek, "opened", "merged");
  if (!prsThisWeek || !prsLastWeek) return null;

  if (!nonNegativeInt(body.streak, 100_000)) return null;

  if (!body.activeDays || typeof body.activeDays !== "object") return null;
  const activeDays = body.activeDays as Record<string, unknown>;
  if (
    !nonNegativeInt(activeDays.thisWeek, 7) ||
    !nonNegativeInt(activeDays.lastWeek, 7)
  ) {
    return null;
  }

  if (!body.issues || typeof body.issues !== "object") return null;
  const issues = body.issues as Record<string, unknown>;
  const issuesThisWeek = countPair(issues.thisWeek, "opened", "closed");
  const issuesLastWeek = countPair(issues.lastWeek, "opened", "closed");
  if (!issuesThisWeek || !issuesLastWeek) return null;

  const topRepo =
    typeof body.topRepo === "string" && REPO_NAME.test(body.topRepo)
      ? body.topRepo
      : null;

  return {
    commits: {
      current: commits.current,
      previous: commits.previous,
      delta,
      trend: delta > 0 ? "up" : delta < 0 ? "down" : "same",
    },
    prs: {
      thisWeek: { opened: prsThisWeek.first, merged: prsThisWeek.second },
      lastWeek: { opened: prsLastWeek.first, merged: prsLastWeek.second },
    },
    streak: body.streak,
    topRepo,
    activeDays: {
      thisWeek: activeDays.thisWeek,
      lastWeek: activeDays.lastWeek,
    },
    issues: {
      thisWeek: {
        opened: issuesThisWeek.first,
        closed: issuesThisWeek.second,
      },
      lastWeek: {
        opened: issuesLastWeek.first,
        closed: issuesLastWeek.second,
      },
    },
  };
}
