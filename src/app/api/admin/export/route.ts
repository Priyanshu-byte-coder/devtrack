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
  return exportCsv("players", playersQuery(filters), async () => {
    const { rows } = await listPlayers(filters, EXPORT_LIMIT);
    return rows.map((player) => ({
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
      commits_per_active_day: player.commits_per_day,
      streak: player.streak,
      country: player.country,
      state: player.region,
      city: player.city,
      college: player.college,
      sponsor: player.is_sponsor,
      joined: player.joined_at,
      flags: player.flags.join(" "),
      checked: player.checked,
    }));
  });
}
