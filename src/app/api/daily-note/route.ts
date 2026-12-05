import { NextResponse, NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";

export const dynamic = "force-dynamic";

async function getAppUserId(req: NextRequest): Promise<string | null> {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) return null;
  const user = await resolveAppUser(session.githubId, session.githubLogin);
  return user?.id ?? null;
}

function isValidDate(value: unknown): value is string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function getYesterdayDate(date: string): string {
  const yesterday = new Date(`${date}T00:00:00.000Z`);
  yesterday.setUTCDate(yesterday.getUTCDate() - 1);
  return yesterday.toISOString().slice(0, 10);
}

export async function GET(req: NextRequest) {
  try {
    const userId = await getAppUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const todayDate = req.nextUrl.searchParams.get("date");
    if (!isValidDate(todayDate)) {
      return NextResponse.json({ error: "A valid local date is required" }, { status: 400 });
    }
    const yesterdayDate = getYesterdayDate(todayDate);

    const { data: todayData, error: todayError } = await supabaseAdmin
      .from("daily_notes")
      .select("*")
      .eq("user_id", userId)
      .eq("date", todayDate)
      .single();

    if (todayError && todayError.code !== "PGRST116") {
      return NextResponse.json({ error: "Failed to fetch daily notes" }, { status: 500 });
    }

    const { data: yesterdayData, error: yesterdayError } = await supabaseAdmin
      .from("daily_notes")
      .select("*")
      .eq("user_id", userId)
      .eq("date", yesterdayDate)
      .single();

    if (yesterdayError && yesterdayError.code !== "PGRST116") {
      return NextResponse.json({ error: "Failed to fetch daily notes" }, { status: 500 });
    }

    return NextResponse.json({
      todayNote: todayData?.note || "",
      yesterdayNote: yesterdayData?.note || "",
    });
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const userId = await getAppUserId(req);
    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const body = await req.json();
    const { note, date } = body ?? {};

    if (!isValidDate(date)) {
      return NextResponse.json({ error: "A valid local date is required" }, { status: 400 });
    }
    if (typeof note !== "string") {
      return NextResponse.json({ error: "Note must be a string" }, { status: 400 });
    }
    if (note.length > 280) {
      return NextResponse.json({ error: "Maximum 280 characters allowed" }, { status: 400 });
    }

    const noteText = note.trim();
    if (!noteText) {
      const { error } = await supabaseAdmin
        .from("daily_notes")
        .delete()
        .eq("user_id", userId)
        .eq("date", date);

      if (error) {
        return NextResponse.json({ error: "Failed to clear note" }, { status: 500 });
      }
      return NextResponse.json({ success: true, cleared: true });
    }

    const { data, error } = await supabaseAdmin
      .from("daily_notes")
      .upsert(
        { user_id: userId, date, note: noteText },
        { onConflict: "user_id,date" }
      )
      .select()
      .single();

    if (error) {
      return NextResponse.json({ error: "Failed to save note" }, { status: 500 });
    }
    return NextResponse.json(data);
  } catch {
    return NextResponse.json({ error: "Something went wrong" }, { status: 500 });
  }
}
