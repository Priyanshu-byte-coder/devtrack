import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase";
import {
  isValidDiscordWebhookUrl,
  sendMilestoneReached,
  sendStreakAtRisk,
  sendWeeklySummary,
} from "@/lib/discord";
import {
  fetchPublicStreak,
  fetchPublicContributions,
} from "@/lib/public-profile-data";
import { fetchWeeklyMergedPrs } from "@/lib/weekly-digest";
import { validateCronRequest } from "@/lib/cron-auth";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const authError = validateCronRequest(req);
  if (authError) return authError;

  const token = process.env.GITHUB_TOKEN;
  const now = new Date();

  let processed = 0;
  let notificationsSent = 0;

  // Paginate the users query. The old implementation did one unbounded
  // `.select()` and pulled every discord user (webhook URL, mute status,
  // etc.) into serverless memory in a single response, then serially
  // walked each one through 2-3 GitHub API roundtrips. Both scaled with
  // total user count, so once discord users cross a few hundred the outer
  // loop couldn't finish within the Vercel function timeout and users at
  // the tail were silently skipped. Mirror the pattern used by
  // /api/cron/sync — 50-user pages, deterministic ordering by id — and
  // push the "20+ hours since last notification" + "not muted" filters
  // into the SQL WHERE clause so we don't fetch rows we'll just skip.
  // See issue #3163.
  const PAGE_SIZE = 50;
  const twentyHoursAgo = new Date(
    now.getTime() - 20 * 60 * 60 * 1000
  ).toISOString();
  const nowIso = now.toISOString();
  // Page by the last id seen, not by offset: every user notified below drops
  // out of the filter, so an offset would skip that many waiting users (#4172).
  let lastId: string | null = null;
  let hasMore = true;

  while (hasMore) {
    // `.or()` for "not-notified-recently" — either the column is NULL or its
    // timestamp is >20h old. Same idea for the mute check: NULL or already
    // in the past.
    let query = supabaseAdmin
      .from("users")
      .select(
        "id, github_login, discord_webhook_url, timezone, last_discord_notification_at, discord_muted_until"
      )
      .not("discord_webhook_url", "is", null)
      .or(
        `last_discord_notification_at.is.null,last_discord_notification_at.lt.${twentyHoursAgo}`
      )
      .or(`discord_muted_until.is.null,discord_muted_until.lt.${nowIso}`);
    if (lastId) query = query.gt("id", lastId);
    const { data: users, error } = await query.order("id").limit(PAGE_SIZE);

    if (error) {
      return NextResponse.json({ error: "Database error" }, { status: 500 });
    }

    if (!users || users.length === 0) {
      hasMore = false;
      break;
    }

    for (const user of users) {
      if (!user.discord_webhook_url) continue;
      if (!isValidDiscordWebhookUrl(user.discord_webhook_url)) continue;

      let tz = user.timezone || "UTC";
      let localHour: number;
      let isSunday = false;

      try {
        const formatter = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          hour: "numeric",
          hour12: false,
          weekday: "short",
        });
        const parts = formatter.formatToParts(now);
        const hourPart = parts.find((p) => p.type === "hour")?.value;
        const weekdayPart = parts.find((p) => p.type === "weekday")?.value;
        localHour = parseInt(hourPart || "0", 10);

        // Handle "24" meaning midnight in some Intl implementations
        if (localHour === 24) localHour = 0;

        isSunday = weekdayPart === "Sun";
      } catch (e) {
        tz = "UTC";
        localHour = now.getUTCHours();
        isSunday = now.getUTCDay() === 0;
      }

      // Any hour of the user's evening, not only 20:00: GitHub drops many
      // scheduled hourly runs, and a dropped 20:00 run used to mean no
      // reminder that day. The 20-hour filter above keeps it to one a day.
      if (localHour < 20) {
        continue;
      }

      // Claim before sending so overlapping runs cannot both notify this user.
      const claim = supabaseAdmin
        .from("users")
        .update({ last_discord_notification_at: nowIso })
        .eq("id", user.id);
      const { data: claimed, error: claimError } = await (
        user.last_discord_notification_at
          ? claim.eq(
              "last_discord_notification_at",
              user.last_discord_notification_at
            )
          : claim.is("last_discord_notification_at", null)
      ).select("id");
      if (claimError || !claimed?.length) {
        if (claimError)
          console.error("Failed to claim Discord notification", claimError);
        continue;
      }
      processed++;

      let sentSomething = false;
      try {
        // The streak the badge and profile show, with the user's timezone
        // deciding which day is today, like `todayStr` below.
        const streakData = await fetchPublicStreak(user.github_login, {
          id: user.id,
          timezone: tz,
        });

        // Determine "today" in the user's timezone (UTC if theirs was invalid)
        const dFmt = new Intl.DateTimeFormat("en-US", {
          timeZone: tz,
          year: "numeric",
          month: "2-digit",
          day: "2-digit",
        });
        const [{ value: mo }, , { value: da }, , { value: ye }] =
          dFmt.formatToParts(now);
        const todayStr = `${ye}-${mo}-${da}`;

        // A freeze-only day keeps the streak alive without a commit, so
        // lastCommitDate is before today even though nothing is at risk.
        const frozeToday = (streakData.freezeDates ?? []).includes(todayStr);
        if (
          !frozeToday &&
          streakData.lastCommitDate !== todayStr &&
          streakData.current > 0
        ) {
          await sendStreakAtRisk(
            user.discord_webhook_url,
            user.github_login,
            streakData.current
          );
          sentSomething = true;
        }

        if (streakData.lastCommitDate === todayStr) {
          const milestones = [7, 14, 30, 100];
          if (milestones.includes(streakData.current)) {
            await sendMilestoneReached(
              user.discord_webhook_url,
              user.github_login,
              streakData.current
            );
            sentSomething = true;
          }
        }
      } catch (err) {
        console.error(
          `Failed to process Discord streak notification for ${user.github_login}`,
          err
        );
      }

      if (isSunday) {
        try {
          // A missing PR count is left out of the summary rather than sent as 0.
          const [contribData, prs] = await Promise.all([
            fetchPublicContributions(user.github_login, token, 7),
            token
              ? fetchWeeklyMergedPrs(user.github_login, token).catch(() => null)
              : null,
          ]);
          const stats = {
            commits: contribData.total,
            prs,
            // The 7-day search spans today and the 7 days before it, so it can
            // hold 8 dates; the summary shows active days out of 7.
            activeDays: Math.min(Object.keys(contribData.data).length, 7),
          };
          await sendWeeklySummary(
            user.discord_webhook_url,
            user.github_login,
            stats
          );
          sentSomething = true;
        } catch (err) {
          console.error(
            `Failed to process Discord weekly summary for ${user.github_login}`,
            err
          );
        }
      }

      if (sentSomething) {
        notificationsSent++;
      } else {
        const { error } = await supabaseAdmin
          .from("users")
          .update({
            last_discord_notification_at: user.last_discord_notification_at,
          })
          .eq("id", user.id)
          .eq("last_discord_notification_at", nowIso);
        if (error)
          console.error("Failed to release Discord notification claim", error);
      }
    }

    // Short page means we've reached the tail — stop paging.
    if (users.length < PAGE_SIZE) {
      hasMore = false;
    } else {
      lastId = users[users.length - 1].id;
    }
  }

  return NextResponse.json({ success: true, processed, notificationsSent });
}
