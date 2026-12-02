import { ImageResponse } from "next/og";
import { recapYear } from "@/content/wrapped";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import { WrappedCard } from "@/lib/og/site-card";

/**
 * The card a shared Year in Code link shows (the share buttons link to
 * /wrapped?year=...). Static, redrawn daily so the featured year rolls over
 * on its own.
 */
export const alt = "GitHub Wrapped: your year in code on DevTrack";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";
export const revalidate = 86400;

export default function Image() {
  return new ImageResponse(<WrappedCard year={recapYear()} />, size);
}
