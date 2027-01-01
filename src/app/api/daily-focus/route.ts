import { NextResponse, NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { stripHtml } from "@/lib/sanitize";
import { isWritableDate } from "@/lib/daily-date";

const MAX_GOAL_LEN = 280;
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string") return false;

  const match = value.match(DATE_PATTERN);
  if (!match) return false;

  const [, year, month, day] = match;
  const date = new Date(`${value}T00:00:00Z`);
  return (
    date.getUTCFullYear() === Number(year) &&
    date.getUTCMonth() + 1 === Number(month) &&
    date.getUTCDate() === Number(day)
  );
}

function validateDate(value: unknown): string | null {
  return isValidDate(value) ? null : "Date must be a valid YYYY-MM-DD value";
}

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await resolveAppUser(session.githubId, session.githubLogin);
    if (!user)
      return NextResponse.json({ error: "User not found" }, { status: 404 });

    const { searchParams } = new URL(req.url);
    let date = searchParams.get("date");

    if (!date) {
      date = new Date().toISOString().split("T")[0];
    }

    const dateError = validateDate(date);
    if (dateError)
      return NextResponse.json({ error: dateError }, { status: 400 });

    const { data, error } = await supabaseAdmin
      .from("daily_focus")
      .select("*")
      .eq("user_id", user.id)
      .eq("date", date)
      .single();

    if (error && error.code !== "PGRST116") {
      return NextResponse.json(
        { error: "Failed to fetch goal" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      goal: data?.goal_text || "",
    });
  } catch (error) {
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await resolveAppUser(session.githubId, session.githubLogin);
    if (!user)
      return NextResponse.json({ error: "User not found" }, { status: 404 });

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }
    const { goal_text, date } = body;

    if (typeof goal_text !== "string" || !goal_text.trim()) {
      return NextResponse.json(
        { error: "Goal cannot be empty" },
        { status: 400 }
      );
    }

    const sanitizedGoal = stripHtml(goal_text);
    if (!sanitizedGoal) {
      return NextResponse.json(
        { error: "Goal cannot be empty" },
        { status: 400 }
      );
    }
    if (sanitizedGoal.length > MAX_GOAL_LEN) {
      return NextResponse.json(
        { error: `Goal must be ${MAX_GOAL_LEN} characters or fewer` },
        { status: 400 }
      );
    }

    const targetDate = date || new Date().toISOString().split("T")[0];
    const dateError = validateDate(targetDate);
    if (dateError)
      return NextResponse.json({ error: dateError }, { status: 400 });
    if (!isWritableDate(targetDate))
      return NextResponse.json(
        { error: "Date is out of the allowed range" },
        { status: 400 }
      );

    const { data, error } = await supabaseAdmin
      .from("daily_focus")
      .upsert(
        { user_id: user.id, date: targetDate, goal_text: sanitizedGoal },
        { onConflict: "user_id,date" }
      )
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { error: "Failed to save goal" },
        { status: 500 }
      );
    }

    return NextResponse.json(data);
  } catch (error) {
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.githubId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const user = await resolveAppUser(session.githubId, session.githubLogin);
    if (!user)
      return NextResponse.json({ error: "User not found" }, { status: 404 });

    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date");

    if (!date) {
      return NextResponse.json({ error: "Date is required" }, { status: 400 });
    }

    const dateError = validateDate(date);
    if (dateError)
      return NextResponse.json({ error: dateError }, { status: 400 });

    const { error } = await supabaseAdmin
      .from("daily_focus")
      .delete()
      .eq("user_id", user.id)
      .eq("date", date);

    if (error) {
      return NextResponse.json(
        { error: "Failed to clear goal" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
