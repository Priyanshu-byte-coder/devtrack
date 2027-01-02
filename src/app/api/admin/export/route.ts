import { NextResponse } from "next/server";
import { EXPORT_LIMIT, listPlayers, logExport } from "@/lib/admin/data";
import { parseFilters, playersHref } from "@/lib/admin/filters";
import { withAdmin } from "@/lib/admin/require-admin";
import { toCsv } from "@/lib/csv";

export const dynamic = "force-dynamic";

/** The Players table, filtered as in the URL, as a spreadsheet. */
export async function GET(request: Request) {
  return withAdmin(async (admin) => {
    const filters = {
      ...parseFilters(Object.fromEntries(new URL(request.url).searchParams)),
      page: 1,
    };
    try {
      const { rows } = await listPlayers(filters, EXPORT_LIMIT);
      const query = playersHref(filters).split("?")[1];
      // Logged first: no download without a record of it.
      await logExport(
        admin,
        `${rows.length} players${query ? `, ${decodeURIComponent(query)}` : ""}`
      );
      const csv = toCsv(
        rows.map((player) => ({
          username: player.login,
          status: player.status,
          rank: player.rank,
          score: player.score,
          tier: player.tier,
          commits: player.commits,
          pull_requests: player.prs,
          reviews: player.reviews,
          active_days: player.active_days,
          commits_per_active_day: player.commits_per_day,
          streak: player.streak,
          country: player.country,
          sponsor: player.is_sponsor,
          joined: player.joined_at,
          flags: player.flags.join(" "),
        }))
      );
      const day = new Date().toISOString().slice(0, 10);
      return new Response(csv, {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="devtrack-players-${day}.csv"`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch (error) {
      console.error("[admin] Export failed:", error);
      return NextResponse.json({ error: "Export failed" }, { status: 500 });
    }
  });
}
