import { cardArt } from "@/lib/og/card-files";
import { cardResponse } from "@/lib/og/card-response";
import { SiteCard } from "@/lib/og/site-card";

/**
 * The default share image (DEFAULT_OG_IMAGE in lib/seo/metadata). JPEG so
 * WhatsApp shows it: it drops previews over about 300 KB. Drawn once at build
 * time, so link-preview crawlers cost no render. The .jpg path keeps it out
 * of the proxy, like the other static images.
 */
export const dynamic = "force-static";

export async function GET() {
  return cardResponse(<SiteCard art={await cardArt("bit")} />, {
    format: "jpeg",
  });
}
