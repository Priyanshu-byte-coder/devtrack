import { throwIfGitHubRateLimited } from "@/lib/github-rate-limit";
import "server-only";
import { after } from "next/server";
import { githubRequest } from "@/lib/github-request";
import { supabaseAdmin } from "@/lib/supabase";
import {
  extractValidRepoFromGoal,
  type ActivityGoal,
} from "@/lib/goals-sync-utils";
import { isActivityDerivedGoalUnit, normalizeGoalUnit } from "@/lib/goal-units";
import { dispatchToAllWebhooks } from "@/lib/webhooks";
export class GoalDatabaseError extends Error {}
const MAX_CONTRIBUTIONS_WINDOW_MS = 365 * 86_400_000;
const REVIEW_GOAL_QUERY = `
  query ReviewGoalCount($login: String!, $from: DateTime!, $to: DateTime!) {
    user(login: $login) {
      contributionsCollection(from: $from, to: $to) {
        totalPullRequestReviewContributions
        pullRequestReviewContributionsByRepository(maxRepositories: 100) {
          repository { nameWithOwner }
          contributions { totalCount }
        }
      }
    }
  }
`;

type ReviewGoalResponse = {
  data?: {
    user?: {
      contributionsCollection?: {
        totalPullRequestReviewContributions?: number;
        pullRequestReviewContributionsByRepository?: Array<{
          repository: { nameWithOwner: string };
          contributions: { totalCount: number };
        }>;
      } | null;
    } | null;
  };
  errors?: unknown[];
};

async function fetchReviewGoalCount(
  login: string,
  periodStart: string,
  end: string,
  repo: string | null,
  token: string,
  signal: AbortSignal
): Promise<number> {
  const startMs = Date.parse(periodStart);
  const endMs = Date.parse(end);
  if (
    !Number.isFinite(startMs) ||
    !Number.isFinite(endMs) ||
    startMs >= endMs
  ) {
    return 0;
  }

  let total = 0;
  for (let cursorMs = startMs; cursorMs < endMs;) {
    const nextMs = Math.min(endMs, cursorMs + MAX_CONTRIBUTIONS_WINDOW_MS);
    const response = await githubRequest("https://api.github.com/graphql", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query: REVIEW_GOAL_QUERY,
        variables: {
          login,
          from: new Date(cursorMs).toISOString(),
          to: new Date(nextMs).toISOString(),
        },
      }),
      signal,
    });
    if (!response.ok) {
      throwIfGitHubRateLimited(response);
      throw new Error("GitHub API error");
    }

    const result = (await response.json()) as ReviewGoalResponse;
    const collection = result.data?.user?.contributionsCollection;
    if (result.errors?.length || !collection) {
      throw new Error("GitHub returned incomplete goal counts");
    }

    if (repo) {
      const entries =
        collection.pullRequestReviewContributionsByRepository ?? [];
      const match = entries.find(
        (entry) =>
          entry.repository.nameWithOwner.toLowerCase() === repo.toLowerCase()
      );
      if (!match && entries.length >= 100) {
        throw new Error("GitHub returned incomplete goal counts");
      }
      total += match?.contributions.totalCount ?? 0;
    } else {
      const count = collection.totalPullRequestReviewContributions;
      if (!Number.isSafeInteger(count) || count! < 0) {
        throw new Error("GitHub returned incomplete goal counts");
      }
      total += count!;
    }

    cursorMs = nextMs;
  }

  return total;
}
/** Share the same GitHub count rules between live sync and rollover history. */
export function createGoalActivityCounter(
  login: string,
  token: string,
  signal: AbortSignal
) {
  const counts = new Map<string, Promise<number>>();

  return (goal: ActivityGoal, start: string, end: string) => {
    const unit = normalizeGoalUnit(goal.unit);
    const repo = extractValidRepoFromGoal(goal);
    const key = JSON.stringify([unit, repo, start, end]);
    const cached = counts.get(key);
    if (cached) return cached;

    const count = (async () => {
      if (unit === "reviews") {
        return fetchReviewGoalCount(login, start, end, repo, token, signal);
      }
      const range = `${start}..${end}`;
      const qualifiers: Record<string, string> = {
        commits: `author:${login} author-date:${range}`,
        prs: `author:${login} type:pr is:merged merged:${range}`,
        issues_closed: `assignee:${login} type:issue state:closed closed:${range}`,
        issues_opened: `author:${login} type:issue created:${range}`,
        open_source_prs: `author:${login} type:pr is:merged merged:${range} -user:${login}`,
      };
      const qualifier = qualifiers[unit];
      if (!isActivityDerivedGoalUnit(unit))
        throw new Error("Not a GitHub activity goal");
      const params = new URLSearchParams({
        q: qualifier + (repo ? ` repo:${repo}` : ""),
        per_page: "1",
      });
      const response = await githubRequest(
        `https://api.github.com/search/${unit === "commits" ? "commits" : "issues"}?${params}`,
        { headers: { Authorization: `Bearer ${token}` }, signal }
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
    })();
    counts.set(key, count);
    return count;
  };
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
      "id,unit,repo,period_start,recurrence,created_at,target,current,title"
    )
    .eq("user_id", userId)
    .limit(100);
  if (error) throw new GoalDatabaseError("Failed to fetch goals");
  const activityGoals = (goals ?? []).filter((goal) =>
    isActivityDerivedGoalUnit(goal.unit)
  );
  if (!activityGoals.length) return { updated: 0, commitCount: 0 };
  const countActivity = createGoalActivityCounter(
    login,
    token,
    AbortSignal.timeout(20_000)
  );
  const updates: {
    id: string;
    count: number;
    target?: number;
    current?: number;
    title?: string;
    unit: string;
    repo: string | null;
    recurrence: string;
    storedPeriodStart: string | null;
  }[] = [];
  for (const goal of activityGoals) {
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
    const count = await countActivity(goal, periodStart, end);
    updates.push({
      id: goal.id,
      count,
      target: goal.target,
      current: goal.current,
      title: goal.title,
      unit: goal.unit,
      repo: goal.repo ?? null,
      recurrence: goal.recurrence,
      storedPeriodStart: goal.period_start ?? null,
    });
  }
  // Validate every upstream count before persisting progress. Errors never become zero.
  let updated = 0;
  for (const update of updates) {
    const isCompletionTransition =
      typeof update.target === "number" &&
      typeof update.current === "number" &&
      update.current < update.target &&
      update.count >= update.target;

    let updateQuery = supabaseAdmin
      .from("goals")
      .update({
        current: update.count,
        last_synced_at: end,
        ...(normalizeGoalUnit(update.unit) !== update.unit
          ? { unit: normalizeGoalUnit(update.unit) }
          : {}),
      })
      .eq("id", update.id)
      .eq("user_id", userId)
      .eq("unit", update.unit)
      .eq("recurrence", update.recurrence);
    if (typeof update.target === "number")
      updateQuery = updateQuery.eq("target", update.target);
    updateQuery = update.repo === null
      ? updateQuery.is("repo", null)
      : updateQuery.eq("repo", update.repo);

    // A scope edit or rollover may have happened while GitHub was counting.
    // Match the period may have happened while GitHub was counting activity.
    // Match the period we read so a stale count cannot enter the new period.
    updateQuery =
      update.storedPeriodStart === null
        ? updateQuery.is("period_start", null)
        : updateQuery.eq("period_start", update.storedPeriodStart);
    // A newer sync can finish first without a period rollover. Never let an
    // older snapshot overwrite it or trigger a second completion event.
    updateQuery = updateQuery.or(
      `last_synced_at.is.null,last_synced_at.lt.${end}`
    );
    const { data, error } = isCompletionTransition
      ? await updateQuery.lt("current", update.target).select("id")
      : await updateQuery.select("id");

    if (error) throw new GoalDatabaseError("Failed to update goals");
    updated += data?.length ?? 0;

    // The conditional update makes concurrent/repeated syncs emit this event
    // only for the request that first moves progress across the target.
    if (isCompletionTransition && data?.length) {
      after(() =>
        dispatchToAllWebhooks(userId, "goal.completed", {
          goalId: update.id,
          title: update.title,
          target: update.target,
          unit: update.unit,
          recurrence: update.recurrence,
          completedAt: end,
        }).catch(() => {})
      );
    }
  }
  return { updated };
}
