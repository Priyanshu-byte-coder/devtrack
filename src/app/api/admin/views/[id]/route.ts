import { NextResponse } from "next/server";
import { deleteView } from "@/lib/admin/data";
import { fail } from "@/lib/admin/moderate";
import { withAdmin } from "@/lib/admin/require-admin";

export const dynamic = "force-dynamic";

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return withAdmin(async (admin) => {
    try {
      if (!(await deleteView((await params).id, admin)))
        return fail("This view no longer exists.", 404);
      return NextResponse.json({ deleted: true });
    } catch (error) {
      console.error("[admin] Could not delete a view:", error);
      return fail("Something went wrong. Nothing was deleted.", 500);
    }
  });
}
