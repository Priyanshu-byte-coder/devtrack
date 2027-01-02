import { archiveLinkRoute } from "@/lib/admin/link-routes";

export const dynamic = "force-dynamic";

const handle = archiveLinkRoute(false);

export async function POST(
  request: Request,
  context: { params: Promise<{ code: string }> }
) {
  return handle(request, context);
}
