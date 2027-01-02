import { moderatePlayers } from "@/lib/admin/moderate";

export const dynamic = "force-dynamic";

/** Hides or restores several players: `action`, `ids` and one `reason`. */
export async function POST(request: Request) {
  return moderatePlayers(request, async ({ action, ids }) => ({ action, ids }));
}
