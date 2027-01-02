import { moderatePlayers } from "@/lib/admin/moderate";

export const dynamic = "force-dynamic";

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  return moderatePlayers(request, async () => ({
    action: "restore",
    ids: [(await params).id],
  }));
}
