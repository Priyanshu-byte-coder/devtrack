import { NextRequest } from "next/server";
import { getOpenSourceContributionsForUser } from "@/lib/open-source-contributions";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ login: string }> }
) {
  const { login } = await params;
  const { owners } = await getOpenSourceContributionsForUser(login);

  return Response.json(
    { owners },
    {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
      },
    }
  );
}
