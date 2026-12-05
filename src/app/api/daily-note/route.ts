import { NextResponse, NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { resolveAppUser } from "@/lib/resolve-user";
import { isValidDateString, previousDateString } from "@/lib/local-date";

export const dynamic = "force-dynamic";

const INVALID_DATE = "Date must be a valid YYYY-MM-DD value";

function utcToday(): string {
  return new Date().toISOString().slice(0, 10);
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

    const { searchParams } = new URL(req.url);
    const requestedDate = searchParams.get("date");
    if (requestedDate !== null && !isValidDateString(requestedDate)) {
      return NextResponse.json({ error: INVALID_DATE }, { status: 400 });
    }

    // The dashboard sends its local calendar date; without it, fall back to UTC.
    const todayDate = requestedDate ?? utcToday();
    const yesterdayDate = previousDateString(todayDate);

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

    const body = await req.json();
    if (!body || typeof body !== "object" || Array.isArray(body)) {
      return NextResponse.json(
        { error: "Request body must be a JSON object" },
        { status: 400 }
      );
    }

    const { note, date } = body as { note?: unknown; date?: unknown };

    if (note !== undefined && typeof note !== "string") {
      return NextResponse.json(
        { error: "Note must be a string" },
        { status: 400 }
      );
    }

    if (typeof note !== "string" || !note.trim()) {
      return NextResponse.json(
        { error: "Note cannot be empty" },
        { status: 400 }
      );
    }

    if (date !== undefined && !isValidDateString(date)) {
      return NextResponse.json({ error: INVALID_DATE }, { status: 400 });
    }

    const trimmedNote = note.trim();
    if (trimmedNote.length > 280) {
      return NextResponse.json(
        { error: "Maximum 280 characters allowed" },
        { status: 400 }
      );
    }

    // The dashboard sends its local calendar date; without it, fall back to UTC.
    const noteDate = (date as string | undefined) ?? utcToday();
    const { data, error } = await supabaseAdmin
      .from("daily_notes")
      .upsert(
        { user_id: userId, date: noteDate, note: trimmedNote },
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

    const { searchParams } = new URL(req.url);
    const date = searchParams.get("date") ?? utcToday();
    if (!isValidDateString(date)) {
      return NextResponse.json({ error: INVALID_DATE }, { status: 400 });
    }

    const { error } = await supabaseAdmin
      .from("daily_notes")
      .delete()
      .eq("user_id", userId)
      .eq("date", date);

    if (error) {
      return NextResponse.json(
        { error: "Failed to clear note" },
        { status: 500 }
      );
    }

    return NextResponse.json({ success: true });
  } catch {
    return NextResponse.json(
      { error: "Something went wrong" },
      { status: 500 }
    );
  }
}
