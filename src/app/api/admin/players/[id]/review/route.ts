import { NextResponse } from "next/server";
import { review } from "@/lib/admin/data";
import { REASON_MAX } from "@/lib/admin/moderate";
import { withAdmin } from "@/lib/admin/require-admin";
import { fail, readBody } from "@/lib/admin/respond";
import { FLAG_TEXT, type Flag } from "@/lib/admin/types";

export const dynamic = "force-dynamic";

const isFlag = (value: unknown): value is Flag =>
  typeof value === "string" && Object.hasOwn(FLAG_TEXT, value);

/**
 * Marks a flagged player as checked, or takes the mark back. A check needs
 * `flags`, the ones the admin was shown.
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAdmin(async (admin) => {
    const { checked, flags, note } = await readBody(request);
    if (typeof checked !== "boolean")
      return fail("Say whether this player is checked.", 400);
    if (checked && !(Array.isArray(flags) && flags.every(isFlag)))
      return fail("Say which flags you checked.", 400);
    const text = typeof note === "string" ? note.trim() : "";
    if (text.length > REASON_MAX)
      return fail(`Keep the note under ${REASON_MAX} characters.`, 400);
    try {
      const result = await review(
        (await params).id,
        checked,
        checked ? (flags as Flag[]) : null,
        text || null,
        admin
      );
      if (!result) return fail("This player no longer exists.", 404);
      if (!result.changed)
        return fail(
          "Nothing was saved: this player changed in the meantime. Look again.",
          409
        );
      return NextResponse.json({ checked });
    } catch (error) {
      console.error("[admin] Could not save a review:", error);
      return fail("Something went wrong. Nothing was changed.", 500);
    }
  });
}
