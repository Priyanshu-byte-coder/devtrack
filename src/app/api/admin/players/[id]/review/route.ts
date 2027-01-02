import { NextResponse } from "next/server";
import { review } from "@/lib/admin/data";
import { REASON_MAX } from "@/lib/admin/moderate";
import { withAdmin } from "@/lib/admin/require-admin";
import { fail, readBody } from "@/lib/admin/respond";

export const dynamic = "force-dynamic";

/** Marks a flagged player as checked, or takes the mark back. */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAdmin(async (admin) => {
    const { checked, note } = await readBody(request);
    if (typeof checked !== "boolean")
      return fail("Say whether this player is checked.", 400);
    const text = typeof note === "string" ? note.trim() : "";
    if (text.length > REASON_MAX)
      return fail(`Keep the note under ${REASON_MAX} characters.`, 400);
    try {
      const result = await review(
        (await params).id,
        checked,
        text || null,
        admin
      );
      if (!result) return fail("This player no longer exists.", 404);
      if (!result.changed)
        return fail("Already done. Reload the page to see it.", 409);
      return NextResponse.json({ checked });
    } catch (error) {
      console.error("[admin] Could not save a review:", error);
      return fail("Something went wrong. Nothing was changed.", 500);
    }
  });
}
