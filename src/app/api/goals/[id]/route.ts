import { extractValidRepoFromGoal } from "@/lib/goals-sync-utils";
import type { Database } from "@/types/supabase";
import { after } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import { dispatchToAllWebhooks } from "@/lib/webhooks";
import { isActivityDerivedGoalUnit, normalizeGoalUnit } from "@/lib/goal-units";

export const dynamic = "force-dynamic";

// Goals whose progress is derived from verified GitHub activity.
// The sync endpoint (/api/goals/sync) is the sole authority for these values;
// client-supplied progress updates must be rejected to prevent fabrication.
// Canonical recurrence values — must stay in sync with the POST route and
// the GET period-reset logic, neither of which has a branch for "daily".
// Accepting "daily" here would write an unrecognised value to the DB that
// the reset logic silently ignores, leaving the goal stuck forever.
const VALID_RECURRENCES = ["none", "weekly", "monthly"] as const;
const MAX_UNIT_LEN = 30;
type Recurrence = (typeof VALID_RECURRENCES)[number];

export async function PATCH(
  req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  const session = await getServerSession(authOptions);
  if (!session?.githubId) {
    return Response.json({ error: "Unauthorized" }, { status: 401 });
  }

  const user = await resolveAppUser(session.githubId, session.githubLogin);
  if (!user) return Response.json({ error: "User not found" }, { status: 404 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400 });
  }

  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    return Response.json({ error: "Invalid request body" }, { status: 400 });
  }

  const updates: Database["public"]["Tables"]["goals"]["Update"] = {};

  const { title, target, unit, recurrence, current, is_public, repo } =
    body as Record<string, unknown>;

  if (title !== undefined) {
    if (typeof title !== "string" || title.trim().length === 0) {
      return Response.json(
        { error: "title must be a non-empty string" },
        { status: 400 }
      );
    }
    if (title.length > 100) {
      return Response.json(
        { error: "title must be 100 characters or fewer" },
        { status: 400 }
      );
    }
    updates.title = title.trim();
  }

  if (target !== undefined) {
    if (
      typeof target !== "number" ||
      !Number.isInteger(target) ||
      target < 1 ||
      target > 10_000
    ) {
      return Response.json(
        { error: "target must be an integer between 1 and 10000" },
        { status: 400 }
      );
    }
    updates.target = target;
  }

  if (unit !== undefined) {
    if (typeof unit !== "string" || unit.trim().length === 0) {
      return Response.json(
        { error: "unit must be a non-empty string" },
        { status: 400 }
      );
    }
    // Same 30-character cap as POST /api/goals.
    updates.unit = normalizeGoalUnit(unit.slice(0, MAX_UNIT_LEN));
  }

  if (repo !== undefined) {
    const safeRepo =
      repo === null || repo === ""
        ? null
        : typeof repo === "string"
          ? extractValidRepoFromGoal({ id: "", unit: "", repo })
          : null;
    if (repo !== null && repo !== "" && !safeRepo)
      return Response.json(
        { error: "repo must be owner/repository" },
        { status: 400 }
      );
    updates.repo = safeRepo;
  }

  if (recurrence !== undefined) {
    if (!VALID_RECURRENCES.includes(recurrence as Recurrence)) {
      return Response.json(
        { error: "recurrence must be 'none', 'weekly', or 'monthly'" },
        { status: 400 }
      );
    }
    updates.recurrence = recurrence as Recurrence;
  }

  if (current !== undefined) {
    if (
      typeof current !== "number" ||
      !Number.isInteger(current) ||
      current < 0
    ) {
      return Response.json(
        { error: "current must be a non-negative integer" },
        { status: 400 }
      );
    }
    updates.current = current;
  }

  if (is_public !== undefined) {
    if (typeof is_public !== "boolean") {
      return Response.json(
        { error: "is_public must be a boolean" },
        { status: 400 }
      );
    }

    updates.is_public = is_public;
  }

  const { data: existingGoal } = await supabaseAdmin
    .from("goals")
    .select("*")
    .eq("id", id)
    .eq("user_id", user.id)
    .single();

  if (!existingGoal) {
    return Response.json({ error: "Goal not found" }, { status: 404 });
  }

  if (Object.keys(updates).length === 0) {
    return Response.json({ goal: existingGoal });
  }

  // Block manual progress edits for activity-derived goal types.
  // These goals are synced from GitHub and setting current directly would
  // allow goal completion without any corresponding real activity.
  if (
    current !== undefined &&
    (isActivityDerivedGoalUnit(existingGoal.unit) ||
      isActivityDerivedGoalUnit(updates.unit ?? existingGoal.unit))
  ) {
    return Response.json(
      {
        error:
          "Progress for activity-derived goals is updated automatically via GitHub sync.",
      },
      { status: 422 }
    );
  }

  const effectiveTarget = updates.target ?? existingGoal.target;
  if (typeof current === "number" && current > effectiveTarget) {
    return Response.json(
      { error: "current cannot exceed target" },
      { status: 400 }
    );
  }

  if (
    (updates.unit && updates.unit !== existingGoal.unit) ||
    (repo !== undefined && updates.repo !== existingGoal.repo)
  ) {
    updates.current = 0;
    updates.last_synced_at = null;
  }

  const wasCompleted = existingGoal.current >= existingGoal.target;
  const { data: updatedGoal, error } = await supabaseAdmin
    .from("goals")
    .update(updates)
    .eq("id", id)
    .eq("user_id", user.id)
    .select()
    .single();

  if (error) {
    return Response.json({ error: "Failed to update goal" }, { status: 500 });
  }

  const isNowCompleted = updatedGoal.current >= updatedGoal.target;

  if (!wasCompleted && isNowCompleted) {
    const completedAt = new Date().toISOString();
    after(() =>
      dispatchToAllWebhooks(user.id, "goal.completed", {
        goalId: updatedGoal.id,
        title: updatedGoal.title,
        target: updatedGoal.target,
        unit: updatedGoal.unit,
        recurrence: updatedGoal.recurrence,
        completedAt,
      }).catch(() => {})
    );
  }

  return Response.json({ goal: updatedGoal });
}

export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params;
  try {
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return Response.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await resolveAppUser(session.githubId, session.githubLogin);
    if (!user) {
      console.error("Failed to resolve user for goals DELETE:", {
        githubId: session.githubId,
      });
      return Response.json({ error: "User not found" }, { status: 404 });
    }

    // Only delete if the goal belongs to the authenticated user
    const { error } = await supabaseAdmin
      .from("goals")
      .delete()
      .eq("id", id)
      .eq("user_id", user.id);

    if (error) {
      console.error("Error deleting goal:", error);
      return Response.json({ error: "Failed to delete goal" }, { status: 500 });
    }

    return Response.json({ success: true }, { status: 200 });
  } catch (error) {
    console.error("Unexpected error in goals DELETE:", error);
    return Response.json({ error: "Internal server error" }, { status: 500 });
  }
}
