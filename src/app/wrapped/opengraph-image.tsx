import { recapYear } from "@/content/wrapped";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import { cardArt } from "@/lib/og/card-files";
import { cardResponse } from "@/lib/og/card-response";
import { WrappedCard } from "@/lib/og/site-card";

/**
 * The card a shared Year in Code link shows (the share buttons link to
 * /wrapped?year=...). Static, redrawn daily so the featured year rolls over
 * on its own.
 */
export const alt = "GitHub Wrapped: your year in code on DevTrack";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/jpeg";
export const revalidate = 86400;

export default async function Image() {
  return cardResponse(
    <WrappedCard year={recapYear()} art={await cardArt("year")} />,
    { format: "jpeg" }
  );
}
