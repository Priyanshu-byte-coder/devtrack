import type { NextRequest } from "next/server";
import { checkBadgeRateLimit, getBadgeClientIp } from "@/lib/badge-rate-limit";
import { getCardData } from "@/lib/gamification/card-data";
import { CARD_SIZES, parseCardSpec } from "@/lib/gamification/card-spec";
import {
  guestCardRedirect,
  memberCardHeaders,
  shareCardResponse,
} from "@/lib/og/card-response";
import { isValidGitHubUsername } from "@/lib/validate-github-username";

export const dynamic = "force-dynamic";

/**
 * GET /api/badge/card/<login>/<spec>
 *
 * A card its owner made in the share studio, as a PNG for READMEs, downloads
 * and link previews. Drawing costs the most, so everything that can refuse an
 * address comes first: the name, its spelling, the rate limit, membership.
 *
 * The whole card is in the path. The query is never read: the CDN ignores it,
 * so anything in there would leak one card into another's address. Every
 * refusal is the static card, because GitHub shows a broken icon for anything
 * but an image.
 */
export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ login: string; spec: string }> }
) {
  const { login, spec: text } = await params;
  const spec = parseCardSpec(text);
  if (!spec || !isValidGitHubUsername(login) || login !== login.toLowerCase())
    return guestCardRedirect(null);

  if (!checkBadgeRateLimit(getBadgeClientIp(req), "stored").allowed)
    return guestCardRedirect(null, "no-store");

  const { incomplete, ...data } = await getCardData(login, spec.stats);
  if (data.state === "guest")
    return guestCardRedirect(
      login,
      incomplete ? "public, max-age=60, s-maxage=300" : undefined
    );
  const { size, ...look } = spec;
  return shareCardResponse(data, {
    look,
    ...CARD_SIZES[size],
    headers: memberCardHeaders(login, incomplete),
  });
}
