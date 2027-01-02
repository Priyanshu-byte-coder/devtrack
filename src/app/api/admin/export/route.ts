import { EXPORT_LIMIT, listPlayers } from "@/lib/admin/data";
import { exportCsv } from "@/lib/admin/export";
import { parseFilters, playersQuery, readParams } from "@/lib/admin/filters";

export const dynamic = "force-dynamic";

/** The Players table, filtered as in the URL, as a spreadsheet. */
export async function GET(request: Request) {
  const filters = {
    ...parseFilters(readParams(new URL(request.url).searchParams)),
    page: 1,
  };
  return exportCsv(request, "players", playersQuery(filters), async () => {
    const { total, rows } = await listPlayers(filters, EXPORT_LIMIT);
    return {
      total,
      rows: rows.map((player) => ({
        username: player.login,
        status: player.status,
        rank: player.rank,
        score: player.score,
        tier: player.tier,
        level: player.level,
        commits: player.commits,
        pull_requests: player.prs,
        reviews: player.reviews,
        active_days: player.active_days,
        commits_30d: player.commits_30d,
        pull_requests_30d: player.prs_30d,
        reviews_30d: player.reviews_30d,
        active_days_30d: player.active_days_30d,
        commits_per_active_day_30d: player.commits_per_day,
        streak: player.streak,
        country: player.country,
        state: player.region,
        city: player.city,
        college: player.college,
        sponsor: player.is_sponsor,
        joined: player.joined_at,
        source: player.source,
        campaign: player.campaign,
        via: player.via_login,
        flags: player.flags.join(" "),
        checked: player.checked,
      })),
    };
  });
}
