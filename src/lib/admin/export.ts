import "server-only";
import { toCsv } from "@/lib/csv";
import { logExport } from "./data";
import { withAdmin } from "./require-admin";
import { fail } from "./respond";

/**
 * A spreadsheet download for admins. `query` is what it was filtered by, and
 * `total` counts the rows that match, also those past the limit.
 */
export function exportCsv(
  request: Request,
  name: "players" | "places",
  query: string,
  load: () => Promise<{ total: number; rows: Record<string, unknown>[] }>
): Promise<Response> {
  return withAdmin(async (admin) => {
    // A link on another site would carry the admin's session and add to the log.
    const from = request.headers.get("sec-fetch-site");
    if (from === "cross-site" || from === "same-site")
      return fail("Forbidden", 403);
    try {
      const { total, rows } = await load();
      const cut = total > rows.length;
      const count = cut ? `first ${rows.length} of ${total}` : rows.length;
      const filters = decodeURIComponent(query.replaceAll("+", " "));
      // Logged first: no download without a record of it.
      await logExport(
        admin,
        `${count} ${name}${filters ? `, ${filters}` : ""}`
      );
      const day = new Date().toISOString().slice(0, 10);
      const part = cut ? `-first-${rows.length}` : "";
      return new Response(toCsv(rows), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="devtrack-${name}-${day}${part}.csv"`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch (error) {
      console.error("[admin] Export failed:", error);
      return fail("The export failed. Try again.", 500);
    }
  });
}
