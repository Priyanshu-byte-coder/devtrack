import type { NextRequest } from "next/server";
import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import { varyOnQuery } from "@/lib/cdn-vary";

/**
 * An old share image that drew whatever numbers its link carried. Nothing on
 * the site uses it any more; links already posted elsewhere now show the
 * person's real card.
 */
export function GET(req: NextRequest) {
  const login = normalizeGitHubUsername(
    req.nextUrl.searchParams.get("username")
  );
  return new Response(null, {
    status: 308,
    headers: {
      Location: login
        ? `/u/${login.toLowerCase()}/opengraph-image`
        : "/og/site.png",
      "Cache-Control": "public, max-age=3600, s-maxage=86400",
      // The CDN has to key on the query, or everyone gets the first login.
      ...varyOnQuery("username"),
    },
  });
}
