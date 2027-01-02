import { isValidGitHubUsername } from "@/lib/validate-github-username";
import { parseDuelSlug, scoreDuel } from "@/lib/duel";
import { getDuelFighter } from "@/lib/duel-data";
import { profileCacheTagHeaders } from "@/lib/public-profile-tags";
import { DuelCard } from "@/lib/gamification/duel-card";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import { cardArt } from "@/lib/og/card-files";
import { cardResponse, shareCardResponse } from "@/lib/og/card-response";

export const runtime = "nodejs";
export const alt = "DevTrack duel";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/jpeg";
// Fighters come from cached reads; a shared duel is rendered once per window.
export const revalidate = 1800;

export default async function Image({
  params,
}: {
  params: Promise<{ users: string }>;
}) {
  const { users } = await params;
  const parsed = parseDuelSlug(users, isValidGitHubUsername);
  const fighters = parsed
    ? await Promise.all(parsed.map((l) => getDuelFighter(l).catch(() => null)))
    : [null, null];
  const [left, right] = fighters;

  const options = {
    format: "jpeg" as const,
    // `revalidate` doesn't reach the CDN for a dynamic segment. The tags let
    // either fighter's settings change or account deletion purge the card.
    headers: {
      "Cache-Control":
        "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800",
      ...profileCacheTagHeaders(parsed ?? []),
    },
  };
  // Unknown or private on either side: the card about nobody, which confirms
  // nothing.
  if (!left || !right) return shareCardResponse({ state: "guest" }, options);
  const [cyan, orange] = await Promise.all([
    cardArt("tower-cyan"),
    cardArt("tower-orange"),
  ]);
  return cardResponse(
    <DuelCard
      left={left}
      right={right}
      result={scoreDuel(left, right)}
      art={{ left: cyan, right: orange }}
    />,
    options
  );
}
