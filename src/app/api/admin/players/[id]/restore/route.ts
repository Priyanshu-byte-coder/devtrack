import { moderationRoute } from "@/lib/admin/moderate";

export const dynamic = "force-dynamic";

const handle = moderationRoute("restore");

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> }
) {
  return handle(request, context);
}
