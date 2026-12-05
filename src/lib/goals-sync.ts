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
/** Bounds the extra searches when a long GitHub outage left several periods unsynced. */
const MAX_RECOUNTED_PERIODS = 5;
/** The last instant of the UTC week (Monday to Sunday) or month containing `at`. */
function periodEndOf(recurrence: "weekly" | "monthly", at: Date) {
  const y = at.getUTCFullYear();
  const m = at.getUTCMonth();
  const next =
    recurrence === "monthly"
      ? Date.UTC(y, m + 1, 1)
      : Date.UTC(y, m, at.getUTCDate() + 7 - ((at.getUTCDay() + 6) % 7));
  return new Date(next - 1);
}
export async function syncGoalsForUser(
  userId: string,
  login: string,
  token: string
) {
  const now = new Date();
  const monday = new Date(now);
  monday.setUTCDate(now.getUTCDate() - ((now.getUTCDay() + 6) % 7));
  monday.setUTCHours(0, 0, 0, 0);
  const end = now.toISOString();
  const { data: goals, error } = await supabaseAdmin
    .from("goals")
    .select(
      "id,unit,repo,period_start,recurrence,created_at,target,current,title,goal_reset_version,last_synced_at"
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
  const archives: {
    id: string;
    target: number;
    periodStart: string;
    periodEnd: string;
    achieved: number;
    /** Set when this sync is the one rolling the goal over. */
    reset?: { version: number; nextStart: string };
  }[] = [];
  const countFor = async (goal: (typeof goals)[number], range: string) => {
    const repo = extractValidRepoFromGoal(goal);
    const qualifiers: Record<string, string> = {
      commits: `author:${login} author-date:${range}`,
      prs: `author:${login} type:pr is:merged merged:${range}`,
      reviews: `reviewed-by:${login} type:pr updated:${range}`,
      issues_closed: `assignee:${login} type:issue state:closed closed:${range}`,
      issues_opened: `author:${login} type:issue created:${range}`,
      open_source_prs: `author:${login} type:pr is:merged merged:${range} -user:${login}`,
    };
    const query = qualifiers[goal.unit] + (repo ? ` repo:${repo}` : "");
    let count = counts.get(query);
    if (count === undefined) {
      const params = new URLSearchParams({ q: query, per_page: "1" });
      const response = await githubRequest(
        `https://api.github.com/search/${goal.unit === "commits" ? "commits" : "issues"}?${params}`,
        {
          headers: { Authorization: `Bearer ${token}` },
          signal: deadline,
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
      count = result.total_count!;
      counts.set(query, count);
    }
    return count;
  };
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
    // A goal still on an earlier period is rolled over here: its finished
    // period is counted exactly, so the archived total includes work done
    // after the last sync. PostgreSQL and JavaScript can format the same
    // instant differently, so compare parsed times.
    let current = goal.current;
    if (
      (goal.recurrence === "weekly" || goal.recurrence === "monthly") &&
      goal.period_start &&
      Date.parse(goal.period_start) < Date.parse(periodStart)
    ) {
      const closedStart = new Date(goal.period_start);
      // The stored period's own end, even when later periods were skipped.
      const closedEnd = periodEndOf(goal.recurrence, closedStart);
      archives.push({
        id: goal.id,
        target: goal.target,
        periodStart: closedStart.toISOString(),
        periodEnd: closedEnd.toISOString(),
        achieved: await countFor(
          goal,
          `${closedStart.toISOString()}..${closedEnd.toISOString()}`
        ),
        reset: { version: goal.goal_reset_version, nextStart: periodStart },
      });
      current = 0;
    }
    const count = await countFor(goal, `${periodStart}..${end}`);
    updates.push({
      id: goal.id,
      count,
      target: goal.target,
      current,
      title: goal.title,
      unit: goal.unit,
      recurrence: goal.recurrence,
    });
  }
  // The goal endpoint and rollover_goals archive the last synced progress
  // when they roll a goal over, and leave last_synced_at alone. A history
  // row ending after the goal's last sync was archived before its period
  // was fully counted, so it's recounted here. A null last_synced_at means
  // the goal's unit or repo was edited (or it never synced): its rows count
  // something else, so they're left as archived.
  const unsynced = new Map(
    goals
      .filter(
        (goal) =>
          (goal.recurrence === "weekly" || goal.recurrence === "monthly") &&
          goal.period_start &&
          goal.last_synced_at &&
          Date.parse(goal.last_synced_at) < Date.parse(goal.period_start)
      )
      .map((goal) => [goal.id, goal])
  );
  // Goals with rows still due after this sync keep last_synced_at at the
  // end of the last row recounted, so the next sync picks up the rest.
  const heldBack = new Map<string, string>();
  if (unsynced.size > 0) {
    const { data: rows, error: historyError } = await supabaseAdmin
      .from("goal_history")
      .select("goal_id,period_start,period_end,target")
      .eq("user_id", userId)
      .in("goal_id", [...unsynced.keys()])
      .order("period_end", { ascending: true })
      .limit(50);
    if (historyError)
      throw new GoalDatabaseError("Failed to fetch goal history");
    const due = (rows ?? []).filter(
      (row) =>
        Date.parse(row.period_end) >
          Date.parse(unsynced.get(row.goal_id)!.last_synced_at!) &&
        !archives.some(
          (a) =>
            a.id === row.goal_id &&
            Date.parse(a.periodStart) === Date.parse(row.period_start)
        )
    );
    // Oldest first, so the rows left over are all newer than the ones done.
    const recount = due.slice(0, MAX_RECOUNTED_PERIODS);
    for (const row of due.slice(MAX_RECOUNTED_PERIODS)) {
      if (heldBack.has(row.goal_id)) continue;
      const done = recount.filter((r) => r.goal_id === row.goal_id);
      heldBack.set(
        row.goal_id,
        done.length > 0
          ? done[done.length - 1].period_end
          : unsynced.get(row.goal_id)!.last_synced_at!
      );
    }
    for (const row of recount) {
      const goal = unsynced.get(row.goal_id)!;
      const start = new Date(row.period_start);
      const stored = new Date(row.period_end);
      // A fallback row spans every period it skipped; keep only its own.
      // A row already ending on a week or month boundary keeps its end, so
      // a later recurrence change can't shorten it.
      const onBoundary =
        stored.getTime() === periodEndOf("weekly", start).getTime() ||
        stored.getTime() === periodEndOf("monthly", start).getTime();
      const ownEnd = periodEndOf(
        goal.recurrence as "weekly" | "monthly",
        start
      );
      const periodEnd = onBoundary || stored < ownEnd ? stored : ownEnd;
      archives.push({
        id: row.goal_id,
        target: row.target,
        periodStart: start.toISOString(),
        periodEnd: periodEnd.toISOString(),
        achieved: await countFor(
          goal,
          `${start.toISOString()}..${periodEnd.toISOString()}`
        ),
      });
    }
  }
  // Validate every upstream count before persisting progress. Errors never become zero.
  for (const archive of archives) {
    // An exact count replaces a row a fallback rollover archived from the
    // last synced progress; the unique (goal_id, period_start) keeps one row.
    const { error: historyError } = await supabaseAdmin
      .from("goal_history")
      .upsert(
        {
          goal_id: archive.id,
          user_id: userId,
          period_start: archive.periodStart,
          period_end: archive.periodEnd,
          target: archive.target,
          achieved: archive.achieved,
          completed: archive.achieved >= archive.target,
        },
        { onConflict: "goal_id,period_start" }
      );
    if (historyError) throw new GoalDatabaseError("Failed to archive goals");
    if (!archive.reset) continue;
    // Same version guard as the goal endpoint, so a concurrent rollover
    // resets the goal once.
    const { error: resetError } = await supabaseAdmin
      .from("goals")
      .update({
        current: 0,
        period_start: archive.reset.nextStart,
        week_start: archive.reset.nextStart.slice(0, 10),
        goal_reset_version: archive.reset.version + 1,
      })
      .eq("id", archive.id)
      .eq("user_id", userId)
      .eq("goal_reset_version", archive.reset.version);
    if (resetError) throw new GoalDatabaseError("Failed to roll over goals");
  }
  for (const update of updates) {
    const isCompletionTransition =
      typeof update.target === "number" &&
      typeof update.current === "number" &&
      update.current < update.target &&
      update.count >= update.target;

    const updateQuery = supabaseAdmin
      .from("goals")
      .update({
        current: update.count,
        last_synced_at: heldBack.get(update.id) ?? end,
      })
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
