import "server-only";
import { NextResponse } from "next/server";
import { toCsv } from "@/lib/csv";
import { logExport } from "./data";
import { withAdmin } from "./require-admin";

/** A spreadsheet download for admins. `query` is what it was filtered by. */
export function exportCsv(
  name: "players" | "places",
  query: string,
  load: () => Promise<Record<string, unknown>[]>
): Promise<Response> {
  return withAdmin(async (admin) => {
    try {
      const rows = await load();
      // Logged first: no download without a record of it.
      await logExport(
        admin,
        `${rows.length} ${name}${query ? `, ${decodeURIComponent(query)}` : ""}`
      );
      const day = new Date().toISOString().slice(0, 10);
      return new Response(toCsv(rows), {
        headers: {
          "Content-Type": "text/csv; charset=utf-8",
          "Content-Disposition": `attachment; filename="devtrack-${name}-${day}.csv"`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch (error) {
      console.error("[admin] Export failed:", error);
      return NextResponse.json({ error: "Export failed" }, { status: 500 });
    }
  });
}
