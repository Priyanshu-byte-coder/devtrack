import "server-only";
import type { ReactElement } from "react";
import { ImageResponse } from "next/og";
import {
  SHARE_CARD_SIZE,
  ShareCard,
  artFor,
  type CardSize,
  type ShareCardData,
} from "@/lib/gamification/share-card";
import { cardArt, cardFonts } from "./card-files";

type Options = Partial<CardSize> & { headers?: Record<string, string> };

/** Draws any card as a PNG, in the site's own fonts. */
export async function cardResponse(card: ReactElement, options: Options = {}) {
  return new ImageResponse(card, {
    ...SHARE_CARD_SIZE,
    ...options,
    fonts: await cardFonts(),
  });
}

/** The profile card with its picture. */
export async function shareCardResponse(
  data: ShareCardData,
  options: Options = {}
) {
  const { headers: _headers, ...size } = options;
  return cardResponse(
    <ShareCard data={data} art={await cardArt(artFor(data))} {...size} />,
    options
  );
}
