import { notFound } from "next/navigation";
import { GUIDES, findGuide } from "@/content/guides";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import { cardArt } from "@/lib/og/card-files";
import { cardResponse } from "@/lib/og/card-response";
import { TitledCard } from "@/lib/og/site-card";

/**
 * A guide's share card: its title in the site's look, so a shared guide
 * reads as that guide in a feed, not as the generic site card. One per guide,
 * drawn at build time.
 */
export const alt = "DevTrack guide";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/jpeg";
export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export default async function Image({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = findGuide(slug);
  if (!guide) notFound();
  return cardResponse(
    <TitledCard
      title={guide.title}
      where="DEVTRACK.LIVE/GUIDES"
      art={await cardArt("climb")}
    />,
    { format: "jpeg" }
  );
}
