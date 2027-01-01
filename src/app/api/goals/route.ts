import { extractValidRepoFromGoal } from "@/lib/goals-sync-utils";
import { after } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { dispatchToAllWebhooks } from "@/lib/webhooks";
import { stripHtml } from "@/lib/sanitize";
import { isActivityDerivedGoalUnit, normalizeGoalUnit } from "@/lib/goal-units";
import { createGoalActivityCounter } from "@/lib/goals-sync";

export const dynamic = "force-dynamic";

interface Goal {
  id: string;
  user_id: string;
  title: string;
  target: number;
  current: number;
  unit: string;
  recurrence: string;
  deadline: string | null;
  period_start: string | null;
  created_at: string;
  goal_reset_version: number;
  is_public: boolean;
  category: GoalCategory | null;
}

interface GoalHistory {
  goal_id: string;
  period_start: string;
  period_end: string;
  target: number;
  achieved: number;
  completed: boolean;
}

type Recurrence = "none" | "weekly" | "monthly";
type GoalCategory = "side-project" | "work" | "dsa" | "open-source";

const VALID_RECURRENCES = ["none", "weekly", "monthly"] as const;
const VALID_CATEGORIES = [
  "side-project",
  "work",
  "dsa",
  "open-source",
] as const;
const MAX_TITLE_LEN = 100;
const MAX_UNIT_LEN = 30;
const MIN_TARGET = 1;
const MAX_TARGET = 10_000;

// Hard cap to prevent storage exhaustion and catastrophic Promise.all execution
const MAX_GOALS_PER_USER = 5;

function escapeIlikePattern(value: string): string {
  return value.replace(/[\\%_]/g, (character) => `\\${character}`);
}

function getPeriodStart(recurrence: Recurrence): string {
  const now = new Date();
  if (recurrence === "weekly") {
    const day = now.getUTCDay();
    const diff = day === 0 ? -6 : 1 - day; // Monday
    const monday = new Date(now);
    monday.setUTCDate(now.getUTCDate() + diff);
    monday.setUTCHours(0, 0, 0, 0);
    return monday.toISOString();
  }
  if (recurrence === "monthly") {
    return new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)
    ).toISOString();
  }
  return now.toISOString(); // Non-recurring goals start at creation and never reset.
}

function getArchivedPeriodEnd(
  start: Date,
  currentStart: Date,
  recurrence: string
): string {
  const next = new Date(start);
  if (recurrence === "weekly") {
    next.setUTCDate(next.getUTCDate() + 7);
  } else {
    next.setUTCMonth(next.getUTCMonth() + 1, 1);
  }
  return new Date(
    Math.min(next.getTime(), currentStart.getTime()) - 1
  ).toISOString();
}

export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  // Added .limit() to bound the database payload and the subsequent Promise.all loop
  const { data: goals, error } = await supabaseAdmin
    .from("goals")
    .select("*")
    .eq("user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(MAX_GOALS_PER_USER);

  if (error) {
    console.error("Failed to fetch goals:", error);
    return Response.json({ error: "Failed to fetch goals" }, { status: 500 });
  }

  const countActivity =
    session.githubLogin && session.accessToken
      ? createGoalActivityCounter(
          session.githubLogin,
          session.accessToken,
          AbortSignal.timeout(5_000)
        )
      : null;

  // Reset progress if we're in a new period
  const processedGoals = await Promise.all(
    (goals ?? []).map(async (goal) => {
      if (goal.recurrence === "none") return goal;

      const periodStart = new Date(
        getPeriodStart(goal.recurrence as Recurrence)
      );
      const storedPeriodStart = goal.period_start
        ? new Date(goal.period_start)
        : new Date(0);

      if (storedPeriodStart < periodStart) {
        const oldVersion = goal.goal_reset_version ?? 0;
        const archivedStart = storedPeriodStart.toISOString();
        const archivedEnd = goal.period_start
          ? getArchivedPeriodEnd(
              storedPeriodStart,
              periodStart,
              goal.recurrence
            )
          : new Date(periodStart.getTime() - 1).toISOString();
        let achieved = goal.current;
        if (
          goal.period_start &&
          countActivity &&
          isActivityDerivedGoalUnit(goal.unit)
        ) {
          try {
            achieved = await countActivity(goal, archivedStart, archivedEnd);
          } catch {
            // Keep the last synced progress if GitHub is temporarily unavailable.
          }
        }

        const { error: historyError } = await supabaseAdmin
          .from("goal_history")
          .insert({
            goal_id: goal.id,
            user_id: goal.user_id,
            period_start: archivedStart,
            period_end: archivedEnd,
            target: goal.target,
            achieved,
            completed: achieved >= goal.target,
          });

        if (historyError && historyError.code !== "23505") {
          console.error(
            "Failed to persist goal history before reset:",
            historyError
          );
          return goal;
        }

        const { data: updated, error } = await supabaseAdmin
          .from("goals")
          .update({
            current: 0,
            period_start: periodStart.toISOString(),
            goal_reset_version: oldVersion + 1,
            week_start: periodStart.toISOString().split("T")[0],
          })
          .eq("id", goal.id)
          .eq("goal_reset_version", oldVersion)
          .or(
            `period_start.lt.${periodStart.toISOString()},period_start.is.null`
          )
          .select()
          .single();

        if (updated) {
          return updated;
        }

        if (error) {
          console.warn("[GOAL_RESET_CONFLICT]", {
            goalId: goal.id,
            oldVersion,
            error,
          });
        }

        const { data: current } = await supabaseAdmin
          .from("goals")
          .select("*")
          .eq("id", goal.id)
          .single();

        return current ?? goal;
      }

      return goal;
    })
  );

  const goalIds = processedGoals
    .map((goal) => goal?.id)
    .filter((id): id is string => Boolean(id));

  let latestHistoryByGoal = new Map<string, GoalHistory>();
  if (goalIds.length > 0) {
    const { data: histories } = await supabaseAdmin
      .from("goal_history")
      .select("goal_id, period_start, period_end, target, achieved, completed")
      .eq("user_id", user.id)
      .in("goal_id", goalIds)
      .order("period_end", { ascending: false });

    latestHistoryByGoal = new Map<string, GoalHistory>();
    for (const history of (histories ?? []) as GoalHistory[]) {
      if (!latestHistoryByGoal.has(history.goal_id)) {
        latestHistoryByGoal.set(history.goal_id, history);
      }
    }
  }

  const goalsWithHistory = processedGoals.map((goal) => ({
    ...goal,
    last_period: latestHistoryByGoal.get(goal.id) ?? null,
  }));

  return Response.json({ goals: goalsWithHistory });
}

export async function POST(req: Request) {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  let body: unknown;

  try {
    body = await req.json();
  } catch (e) {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null) {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const { title, target, unit, recurrence, deadline, category, repo } =
    body as Record<string, unknown>;

  if (typeof title !== "string" || title.trim().length === 0) {
    return Response.json(
      { error: "title must be a non-empty string" },
      { status: 400 }
    );
  }
  const sanitizedTitle = stripHtml(title);
  if (sanitizedTitle.length === 0) {
    return Response.json({ error: "title must not be empty" }, { status: 400 });
  }
  if (sanitizedTitle.length > MAX_TITLE_LEN) {
    return Response.json(
      { error: `title must be ${MAX_TITLE_LEN} characters or fewer` },
      { status: 400 }
    );
  }
  if (
    typeof target !== "number" ||
    !Number.isInteger(target) ||
    target < MIN_TARGET ||
    target > MAX_TARGET
  ) {
    return Response.json(
      {
        error: `target must be an integer between ${MIN_TARGET} and ${MAX_TARGET}`,
      },
      { status: 400 }
    );
  }

  const safeRepo =
    repo == null || repo === ""
      ? null
      : typeof repo === "string"
        ? extractValidRepoFromGoal({ id: "", unit: "", repo })
        : null;
  if (repo != null && repo !== "" && !safeRepo)
    return Response.json(
      { error: "repo must be owner/repository" },
      { status: 400 }
    );

  const safeUnit =
    typeof unit === "string"
      ? normalizeGoalUnit(unit.slice(0, MAX_UNIT_LEN))
      : "commits";
  const safeRecurrence: Recurrence = VALID_RECURRENCES.includes(
    recurrence as Recurrence
  )
    ? (recurrence as Recurrence)
    : "none";
  const safeCategory: GoalCategory | null = VALID_CATEGORIES.includes(
    category as GoalCategory
  )
    ? (category as GoalCategory)
    : null;

  let safeDeadline: string | null = null;
  if (typeof deadline === "string") {
    const d = new Date(deadline);
    if (!isNaN(d.getTime())) {
      d.setUTCHours(23, 59, 59, 999);
      safeDeadline = d.toISOString();
    }
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  const { data: existing } = await supabaseAdmin
    .from("goals")
    .select("id")
    .eq("user_id", user.id)
    .ilike("title", escapeIlikePattern(sanitizedTitle))
    .maybeSingle();

  if (existing) {
    return Response.json(
      {
        error: "Task with this title already exists",
        code: "DUPLICATE_TASK_TITLE",
      },
      { status: 400 }
    );
  }

  // Pre-check count query using head option for peak performance
  const { count, error: countError } = await supabaseAdmin
    .from("goals")
    .select("*", { count: "exact", head: true })
    .eq("user_id", user.id);

  if (countError) {
    return Response.json(
      { error: "Failed to verify goal limits" },
      { status: 500 }
    );
  }

  if ((count ?? 0) >= MAX_GOALS_PER_USER) {
    return Response.json(
      { error: `You can have at most ${MAX_GOALS_PER_USER} goals.` },
      { status: 400 }
    );
  }
  const { data: goal, error } = await supabaseAdmin
    .from("goals")
    .insert({
      user_id: user.id,
      title: sanitizedTitle,
      target,
      unit: safeUnit,
      repo: safeRepo,
      recurrence: safeRecurrence,
      period_start: getPeriodStart(safeRecurrence),
      deadline: safeDeadline,
      category: safeCategory,
      current: 0,
      goal_reset_version: 0,
    })
    .select()
    .single();

  if (error) {
    console.error("Failed to create goal:", error);
    return Response.json({ error: "Failed to create goal" }, { status: 500 });
  }
  // after() keeps a serverless function alive until the webhook is delivered.
  after(() =>
    dispatchToAllWebhooks(user.id, "goal.created", {
      goalId: goal.id,
      title: goal.title,
      target: goal.target,
      unit: goal.unit,
      recurrence: goal.recurrence,
      category: goal.category,
    }).catch(() => {})
  );

  return Response.json({ goal }, { status: 201 });
}
