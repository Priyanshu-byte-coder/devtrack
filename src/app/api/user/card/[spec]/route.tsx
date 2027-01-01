import { NextResponse } from "next/server";
import { checkBadgeRateLimit } from "@/lib/badge-rate-limit";
import { getCardData } from "@/lib/gamification/card-data";
import { CARD_SIZES, parseCardSpec } from "@/lib/gamification/card-spec";
import { shareCardResponse } from "@/lib/og/card-response";
import { getViewerLogin } from "@/lib/viewer-login";

export const dynamic = "force-dynamic";

const NO_STORE = { "Cache-Control": "private, no-store" };
const refuse = (error: string, status: number) =>
  NextResponse.json({ error }, { status, headers: NO_STORE });

/**
 * GET /api/user/card/<spec>
 *
 * The signed-in member's own card for the share studio's Download button,
 * drawn now. /api/badge/card is the same picture for everyone else, but the
 * CDN may hold an older one than the preview shows.
 */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ spec: string }> }
) {
  const spec = parseCardSpec((await params).spec);
  if (!spec) return refuse("Unknown card", 404);
  const login = (await getViewerLogin())?.toLowerCase();
  if (!login) return refuse("Unauthorized", 401);
  // Every request draws a picture. 20 a minute is plenty for one person.
  if (!checkBadgeRateLimit(`card:${login}`).allowed)
    return refuse("Too many requests", 429);

  const { incomplete, ...data } = await getCardData(login, spec.stats);
  // A file is kept for good: better none than one with parts missing.
  if (incomplete) return refuse("Card unavailable", 503);
  if (data.state === "guest") return refuse("No public profile", 404);
  const { size, ...look } = spec;
  return shareCardResponse(data, {
    look,
    ...CARD_SIZES[size],
    headers: NO_STORE,
  });
}
