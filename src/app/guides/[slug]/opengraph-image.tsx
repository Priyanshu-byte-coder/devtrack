import { ImageResponse } from "next/og";
import { notFound } from "next/navigation";
import { GUIDES, findGuide } from "@/content/guides";
import { SHARE_CARD_SIZE } from "@/lib/gamification/share-card";
import { TitledCard } from "@/lib/og/site-card";

/**
 * A guide's share card: its title on the arcade frame, so a shared guide
 * reads as that guide in a feed, not as the generic site card. One per guide,
 * drawn at build time.
 */
export const alt = "DevTrack guide";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";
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
  return new ImageResponse(
    <TitledCard
      eyebrow="DEVTRACK GUIDE"
      title={guide.title}
      footer="DEVTRACK.LIVE/GUIDES"
    />,
    size
  );
}
