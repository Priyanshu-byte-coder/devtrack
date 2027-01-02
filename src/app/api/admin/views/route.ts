import { NextResponse } from "next/server";
import { saveView } from "@/lib/admin/data";
import { parseFilters, playersQuery, readParams } from "@/lib/admin/filters";
import { fail, readBody } from "@/lib/admin/moderate";
import { withAdmin } from "@/lib/admin/require-admin";

export const dynamic = "force-dynamic";

const NAME_MAX = 40;
const QUERY_MAX = 2000;

/** Saves filters of the Players table under a `name`, for all admins. */
export async function POST(request: Request) {
  return withAdmin(async (admin) => {
    const body = await readBody(request);
    const name = typeof body.name === "string" ? body.name.trim() : "";
    if (!name || name.length > NAME_MAX)
      return fail(`Give a name of up to ${NAME_MAX} characters.`, 400);
    // Read and written again, so only known filters are ever saved.
    const query = playersQuery({
      ...parseFilters(
        readParams(typeof body.query === "string" ? body.query : "")
      ),
      page: 1,
    });
    if (!query) return fail("Set a filter first.", 400);
    if (query.length > QUERY_MAX) return fail("Too many filters to save.", 400);
    try {
      if (!(await saveView(name, query, admin)))
        return fail(
          "That name is taken, or there are 30 saved views already.",
          409
        );
      return NextResponse.json({ name }, { status: 201 });
    } catch (error) {
      console.error("[admin] Could not save a view:", error);
      return fail("Something went wrong. Nothing was saved.", 500);
    }
  });
}
