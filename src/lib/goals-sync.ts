import { throwIfGitHubRateLimited } from "@/lib/github-rate-limit";
import "server-only";
import { githubRequest } from "@/lib/github-request";
import { supabaseAdmin } from "@/lib/supabase";
import { extractValidRepoFromGoal } from "@/lib/goals-sync-utils";
import { dispatchToAllWebhooks } from "@/lib/webhooks";
export class GoalDatabaseError extends Error {}
const UNITS = [
  "commits",
  "prs",
  "reviews",
  "issues_closed",
  "issues_opened",
  "open_source_prs",
];
/** Builds the GitHub search query that counts a goal's progress between two instants. */
function goalProgressQuery(
  unit: string,
  login: string,
  repo: string | null,
  from: string,
  to: string
) {
  const range = `${from}..${to}`;
  const qualifiers: Record<string, string> = {
    commits: `author:${login} author-date:${range}`,
    prs: `author:${login} type:pr is:merged merged:${range}`,
    reviews: `reviewed-by:${login} type:pr updated:${range}`,
    issues_closed: `assignee:${login} type:issue state:closed closed:${range}`,
    issues_opened: `author:${login} type:issue created:${range}`,
    open_source_prs: `author:${login} type:pr is:merged merged:${range} -user:${login}`,
  };
  return qualifiers[unit] + (repo ? ` repo:${repo}` : "");
}

async function searchGoalCount(
  unit: string,
  query: string,
  token: string,
  signal: AbortSignal
) {
  const params = new URLSearchParams({ q: query, per_page: "1" });
  const response = await githubRequest(
    `https://api.github.com/search/${unit === "commits" ? "commits" : "issues"}?${params}`,
    {
      headers: { Authorization: `Bearer ${token}` },
      signal,
    }
  );
  if (!response.ok) {
    throwIfGitHubRateLimited(response);
    throw new Error("GitHub API error");
  }
  const result = (await response.json()) as {
    total_count?: number;
    incomplete_results?: boolean;
  };
  if (
    result.incomplete_results ||
    !Number.isSafeInteger(result.total_count) ||
    result.total_count! < 0
  ) {
    throw new Error("GitHub returned incomplete goal counts");
  }
  return result.total_count!;
}

function currentPeriodStart(recurrence: string, now: Date) {
  if (recurrence === "monthly")
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monday = new Date(now);
  monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
  monday.setUTCHours(0, 0, 0, 0);
  return monday;
}

/** The first instant of the period after the one that contains `start`. */
function nextPeriodStart(recurrence: string, start: Date) {
  if (recurrence === "monthly")
    return new Date(
      Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1)
    );
  const monday = currentPeriodStart("weekly", start);
  monday.setUTCDate(monday.getUTCDate() + 7);
  return monday;
}

/** A goal left idle longer than this keeps the old single-row archive. */
const MAX_ARCHIVED_PERIODS = 12;

/**
 * Archives every finished period of a rolled-over weekly or monthly goal using
 * the real GitHub total for that period, not the last value a sync happened to
 * store. Each period gets its own history row that ends with that period.
 *
 * Goals that cannot be recounted (GitHub unreachable, unsupported unit, too
 * many missed periods) are left untouched, so the endpoint and the scheduled
 * rollover still archive them the way they always did.
 */
export async function archiveFinishedGoalPeriods(
  userId: string,
  login: string,
  token: string
) {
  const now = new Date();
  const { data: goals, error } = await supabaseAdmin
    .from("goals")
    .select(
      "id,unit,repo,period_start,recurrence,target,current,goal_reset_version"
    )
    .eq("user_id", userId)
    .in("recurrence", ["weekly", "monthly"])
    .in("unit", UNITS)
    .limit(100);
  if (error) throw new GoalDatabaseError("Failed to fetch goals");

  const deadline = AbortSignal.timeout(20_000);
  const counts = new Map<string, number>();
  let archived = 0;
  for (const goal of goals ?? []) {
    if (!goal.period_start) continue;
    const storedStart = new Date(goal.period_start);
    const newStart = currentPeriodStart(goal.recurrence, now);
    if (!(storedStart.getTime() < newStart.getTime())) continue;

    const periods: { start: Date; end: Date }[] = [];
    for (
      let start = storedStart;
      start.getTime() < newStart.getTime();
      start = nextPeriodStart(goal.recurrence, start)
    ) {
      const next = nextPeriodStart(goal.recurrence, start);
      periods.push({ start, end: new Date(next.getTime() - 1) });
      if (periods.length > MAX_ARCHIVED_PERIODS) break;
    }
    if (periods.length > MAX_ARCHIVED_PERIODS) continue;

    const repo = extractValidRepoFromGoal(goal);
    const rows: {
      goal_id: string;
      user_id: string;
      period_start: string;
      period_end: string;
      target: number;
      achieved: number;
      completed: boolean;
    }[] = [];
    try {
      for (const period of periods) {
        const query = goalProgressQuery(
          goal.unit,
          login,
          repo,
          period.start.toISOString(),
          period.end.toISOString()
        );
        let count = counts.get(query);
        if (count === undefined) {
          count = await searchGoalCount(goal.unit, query, token, deadline);
          counts.set(query, count);
        }
        rows.push({
          goal_id: goal.id,
          user_id: userId,
          period_start: period.start.toISOString(),
          period_end: period.end.toISOString(),
          target: goal.target,
          achieved: count,
          completed: count >= goal.target,
        });
      }
    } catch {
      continue;
    }

    const { error: historyError } = await supabaseAdmin
      .from("goal_history")
      .insert(rows);
    // 23505: another request already archived these periods.
    if (historyError && historyError.code !== "23505") continue;

    const oldVersion = goal.goal_reset_version ?? 0;
    const { data: updated, error: updateError } = await supabaseAdmin
      .from("goals")
      .update({
        current: 0,
        period_start: newStart.toISOString(),
        goal_reset_version: oldVersion + 1,
        week_start: newStart.toISOString().split("T")[0],
      })
      .eq("id", goal.id)
      .eq("user_id", userId)
      .eq("goal_reset_version", oldVersion)
      .lt("period_start", newStart.toISOString())
      .select("id");
    if (!updateError && updated?.length) archived++;
  }
  return { archived };
}

export async function syncGoalsForUser(
  userId: string,
  login: string,
  token: string
) {
  const now = new Date();
  const monday = currentPeriodStart("weekly", now);
  const end = now.toISOString();
  const { data: goals, error } = await supabaseAdmin
    .from("goals")
    .select(
      "id,unit,repo,period_start,recurrence,created_at,target,current,title"
    )
    .eq("user_id", userId)
    .in("unit", UNITS)
    .limit(100);
  if (error) throw new GoalDatabaseError("Failed to fetch goals");
  if (!goals?.length) return { updated: 0, commitCount: 0 };
  const deadline = AbortSignal.timeout(20_000);
  const counts = new Map<string, number>();
  const updates: {
    id: string;
    count: number;
    target?: number;
    current?: number;
    title?: string;
    unit: string;
    recurrence: string;
  }[] = [];
  for (const goal of goals) {
    let periodStart =
      goal.recurrence === "weekly"
        ? monday.toISOString()
        : goal.recurrence === "monthly"
          ? new Date(
              Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
            ).toISOString()
          : (goal.period_start ?? monday.toISOString());
    if (
      goal.recurrence === "none" &&
      goal.created_at &&
      goal.created_at > periodStart
    )
      periodStart = goal.created_at;
    // A rollover must be archived by the goal endpoint before changing its progress.
    // PostgreSQL and JavaScript can format the same instant differently.
    if (
      goal.recurrence !== "none" &&
      goal.period_start &&
      Date.parse(goal.period_start) < Date.parse(periodStart)
    )
      continue;
    const repo = extractValidRepoFromGoal(goal);
    const query = goalProgressQuery(goal.unit, login, repo, periodStart, end);
    let count = counts.get(query);
    if (count === undefined) {
      count = await searchGoalCount(goal.unit, query, token, deadline);
      counts.set(query, count);
    }
    updates.push({
      id: goal.id,
      count,
      target: goal.target,
      current: goal.current,
      title: goal.title,
      unit: goal.unit,
      recurrence: goal.recurrence,
    });
  }
  // Validate every upstream count before persisting progress. Errors never become zero.
  for (const update of updates) {
    const isCompletionTransition =
      typeof update.target === "number" &&
      typeof update.current === "number" &&
      update.current < update.target &&
      update.count >= update.target;

    const updateQuery = supabaseAdmin
      .from("goals")
      .update({ current: update.count, last_synced_at: end })
      .eq("id", update.id)
      .eq("user_id", userId);

    const { data, error } = isCompletionTransition
      ? await updateQuery.lt("current", update.target).select("id")
      : await updateQuery;
    if (error) throw new GoalDatabaseError("Failed to update goals");

    // The conditional update makes concurrent/repeated syncs emit this event
    // only for the request that first moves progress across the target.
    if (isCompletionTransition && data?.length) {
      dispatchToAllWebhooks(userId, "goal.completed", {
        goalId: update.id,
        title: update.title,
        target: update.target,
        unit: update.unit,
        recurrence: update.recurrence,
        completedAt: end,
      }).catch(() => {});
    }
  }
  return { updated: updates.length };
}
