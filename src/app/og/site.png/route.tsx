import { cardArt } from "@/lib/og/card-files";
import { cardResponse } from "@/lib/og/card-response";
import { SiteCard } from "@/lib/og/site-card";

/**
 * The PNG share image that pages linked to before site.jpg. Kept because
 * chat apps and feeds store a card's address for weeks. Drawn once at build
 * time; the .png path keeps it out of the proxy.
 */
export const dynamic = "force-static";

export async function GET() {
  return cardResponse(<SiteCard art={await cardArt("bit")} />);
}
