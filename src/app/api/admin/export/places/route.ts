import { EXPORT_LIMIT, listPlaces } from "@/lib/admin/data";
import { exportCsv } from "@/lib/admin/export";
import { parsePlaces, placesQuery, readParams } from "@/lib/admin/filters";

export const dynamic = "force-dynamic";

/** The Places table, filtered as in the URL, as a spreadsheet. */
export async function GET(request: Request) {
  const filters = {
    ...parsePlaces(readParams(new URL(request.url).searchParams)),
    page: 1,
  };
  return exportCsv("places", placesQuery(filters), async () => {
    const { rows } = await listPlaces(filters, EXPORT_LIMIT);
    return rows.map((place) => ({
      [filters.kind === "region" ? "state" : filters.kind]: place.name,
      ...(filters.kind === "city" && { state: place.region }),
      ...(filters.kind !== "country" &&
        filters.kind !== "college" && { country: place.country }),
      players: place.players,
      listed: place.listed,
      new_in_30_days: place.new_30,
      new_in_30_days_before: place.previous_30,
      average_score: place.average_score,
      top_player: place.top?.login,
    }));
  });
}
