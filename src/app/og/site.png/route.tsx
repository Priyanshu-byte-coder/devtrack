import { ImageResponse } from "next/og";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import { SiteCard } from "@/lib/og/site-card";

/**
 * The default share image (DEFAULT_OG_IMAGE in lib/seo/metadata). Drawn once
 * at build time, so link-preview crawlers cost no render. The .png path keeps
 * it out of the proxy, like the other static images.
 */
export const dynamic = "force-static";

export function GET() {
  return new ImageResponse(<SiteCard />, SHARE_CARD_SIZE);
}
