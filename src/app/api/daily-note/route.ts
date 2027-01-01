import { NextResponse, NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { isWritableDate } from "@/lib/daily-date";

export const dynamic = "force-dynamic";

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

function utcToday(): string {
  return new Date().toISOString().split("T")[0];
}

/**
 * The day before `date` (a YYYY-MM-DD calendar date), computed with
 * date-only arithmetic so the result does not depend on the server's
 * timezone. `new Date("2026-12-09T00:00:00Z")` is midnight UTC, and
 * subtracting a UTC day from it always lands on the previous calendar day.
 */
function previousDay(date: string): string {
  const parsed = new Date(`${date}T00:00:00Z`);
  parsed.setUTCDate(parsed.getUTCDate() - 1);
  return parsed.toISOString().split("T")[0];
}

async function getAppUserId(req: NextRequest): Promise<string | null> {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) return null;
  const user = await resolveAppUser(session.githubId, session.githubLogin);
  return user?.id ?? null;
}

export async function GET(req: NextRequest) {
  try {
    const userId = await getAppUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    // The widget sends the user's local date (?date=YYYY-MM-DD). Without it
    // we fall back to the server's UTC date so older clients keep working.
    // Using the UTC date unconditionally is the bug in #4715: east of UTC
    // (e.g. 00:00-08:00 in China) "today" was still yesterday in UTC, so
    // the widget showed yesterday's plan as today's and edits overwrote it.
    const { searchParams } = new URL(req.url);
    const todayDate = searchParams.get("date") ?? utcToday();

    const dateError = validateDate(todayDate);
    if (dateError) {
      return NextResponse.json({ error: dateError }, { status: 400 });
    }

    const yesterdayDate = previousDay(todayDate);

    const { data: todayData, error: todayError } = await supabaseAdmin
      .from("daily_notes")
      .select("*")
      .eq("user_id", userId)
      .eq("date", todayDate)
      .single();

    if (todayError && todayError.code !== "PGRST116") {
      return NextResponse.json(
        { error: "Failed to fetch daily notes" },
        { status: 500 }
      );
    }

    const { data: yesterdayData, error: yesterdayError } = await supabaseAdmin
      .from("daily_notes")
      .select("*")
      .eq("user_id", userId)
      .eq("date", yesterdayDate)
      .single();

    if (yesterdayError && yesterdayError.code !== "PGRST116") {
      return NextResponse.json(
        { error: "Failed to fetch daily notes" },
        { status: 500 }
      );
    }

    return NextResponse.json({
      date: todayDate,
      todayNote: todayData?.note || "",
      yesterdayNote: yesterdayData?.note || "",
    });
  } catch {
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getAppUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    let body: unknown;
    try {
      body = await req.json();
    } catch {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }

    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Invalid request body" },
        { status: 400 }
      );
    }

    const note = (body as Record<string, unknown>).note;
    if (note !== undefined && typeof note !== "string") {
      return NextResponse.json(
        { error: "Note must be a string" },
        { status: 400 }
      );
    }

    if (!note || !note.trim()) {
      return NextResponse.json(
        { error: "Note cannot be empty" },
        { status: 400 }
      );
    }

    if (note.length > 280) {
      return NextResponse.json(
        { error: "Maximum 280 characters allowed" },
        { status: 400 }
      );
    }

    // The widget sends the user's local date. Without it we fall back to
    // the server's UTC date so older clients keep working (see GET above).
    const targetDate = (body as Record<string, unknown>).date ?? utcToday();
    // The typeof check narrows targetDate to string for the upsert below;
    // validateDate rejects anything that is not a real YYYY-MM-DD date.
    if (typeof targetDate !== "string" || validateDate(targetDate)) {
      return NextResponse.json(
        { error: "Date must be a valid YYYY-MM-DD value" },
        { status: 400 }
      );
    }

    if (!isWritableDate(targetDate)) {
      return NextResponse.json(
        { error: "Date is out of the allowed range" },
        { status: 400 }
      );
    }

    const { data, error } = await supabaseAdmin
      .from("daily_notes")
      .upsert(
        { user_id: userId, date: targetDate, note: note.trim() },
        { onConflict: "user_id,date" }
      )
      .select()
      .single();

    if (error) {
      return NextResponse.json(
        { error: "Failed to save note" },
        { status: 500 }
      );
    }

    return NextResponse.json(data);
  } catch {
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const userId = await getAppUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const targetDate = req.nextUrl.searchParams.get("date") ?? utcToday();
    const dateError = validateDate(targetDate);
    if (dateError) {
      return NextResponse.json({ error: dateError }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from("daily_notes")
      .delete()
      .eq("user_id", userId)
      .eq("date", targetDate);

    if (error) {
      return NextResponse.json(
        { error: "Failed to clear note" },
        { status: 500 }
      );
    }

    return new NextResponse(null, { status: 204 });
  } catch {
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
