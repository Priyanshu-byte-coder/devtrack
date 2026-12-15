import { NextRequest } from "next/server";
import { logError } from "@/lib/error-handler";
import {
  getOpenSourceContributionsForUser,
  type OpenSourceOwnerSummary,
} from "@/lib/open-source-contributions";
import { profileCacheTagHeaders } from "@/lib/public-profile-tags";
import { isValidGitHubUsername } from "@/lib/validate-github-username";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ login: string }> }
) {
  const { login } = await params;

  let owners: OpenSourceOwnerSummary[];
  try {
    ({ owners } = await getOpenSourceContributionsForUser(login));
  } catch (error) {
    logError(error, {
      endpoint: "/api/users/[login]/open-source",
      operation: "get_open_source_contributions",
      additionalContext: { login },
    });
    // Not cached, so the next request reads the table again.
    return Response.json(
      { error: "Open-source contributions are unavailable" },
      { status: 500, headers: { "Cache-Control": "no-store" } }
    );
  }

  const cacheTags = isValidGitHubUsername(login)
    ? profileCacheTagHeaders([login])
    : {};

  return Response.json(
    { owners },
    {
      headers: {
        "Cache-Control": "public, s-maxage=300, stale-while-revalidate=600",
        ...cacheTags,
      },
    }
  );
}
