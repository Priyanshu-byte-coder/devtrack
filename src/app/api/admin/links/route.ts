import { createLinkRoute } from "@/lib/admin/link-routes";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  return createLinkRoute(request);
}
