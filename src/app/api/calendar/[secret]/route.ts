import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";

export const dynamic = "force-dynamic";

const NO_STORE = "private, no-store";

function escapeText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

function toIcsUtc(iso: string): string | null {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return date
    .toISOString()
    .replace(/[-:]/g, "")
    .replace(/\.\d{3}/, "");
}

function hashSecret(secret: string): string {
  return createHash("sha256").update(secret).digest("hex");
}

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ secret: string }> }
) {
  const { secret } = await params;

  const { data: user } = await supabaseAdmin
    .from("users")
    .select("id")
    .eq("calendar_feed_secret_hash", hashSecret(secret))
    .maybeSingle();

  // Unknown or revoked secret: indistinguishable 404, never cacheable.
  if (!user) {
    return new Response("Not Found", {
      status: 404,
      headers: { "Cache-Control": NO_STORE },
    });
  }

  try {
    const [goalsRes, milestonesRes] = await Promise.all([
      supabaseAdmin
        .from("goals")
        .select(
          "id, title, current, target, deadline, recurrence, period_start"
        )
        .eq("user_id", user.id)
        .limit(5),
      supabaseAdmin
        .from("milestones")
        .select("id, title, current_value, target_value, target_date")
        .eq("user_id", user.id)
        .limit(20),
    ]);

    const now = toIcsUtc(new Date().toISOString()) ?? "";
    const lines: string[] = [
      "BEGIN:VCALENDAR",
      "VERSION:2.0",
      "PRODID:-//DevTrack//Calendar Feed//EN",
    ];

    for (const goal of goalsRes.data ?? []) {
      // Completed goals (current >= target) and goals with no date to show
      // are excluded; column-to-column comparison has to happen in JS.
      if (goal.current >= goal.target) continue;
      if (!goal.deadline && goal.recurrence === "none") continue;
      const start = toIcsUtc(goal.deadline ?? goal.period_start ?? "");
      if (!start) continue;
      lines.push(
        "BEGIN:VEVENT",
        `UID:goal-${goal.id}@devtrack.live`,
        `DTSTAMP:${now}`,
        `DTSTART:${start}`
      );
      if (goal.recurrence === "weekly" || goal.recurrence === "monthly") {
        lines.push(`RRULE:FREQ=${goal.recurrence.toUpperCase()}`);
      }
      lines.push(`SUMMARY:${escapeText(goal.title)}`, "END:VEVENT");
    }

    for (const milestone of milestonesRes.data ?? []) {
      if (milestone.current_value >= milestone.target_value) continue;
      lines.push(
        "BEGIN:VEVENT",
        `UID:milestone-${milestone.id}@devtrack.live`,
        `DTSTAMP:${now}`,
        `DTSTART;VALUE=DATE:${milestone.target_date.replace(/-/g, "")}`,
        `SUMMARY:${escapeText(milestone.title)}`,
        "END:VEVENT"
      );
    }

    lines.push("END:VCALENDAR");

    return new Response(`${lines.join("\r\n")}\r\n`, {
      status: 200,
      headers: {
        "Content-Type": "text/calendar; charset=utf-8",
        "Cache-Control": NO_STORE,
      },
    });
  } catch {
    return new Response("Internal Server Error", {
      status: 500,
      headers: { "Cache-Control": NO_STORE },
    });
  }
}
