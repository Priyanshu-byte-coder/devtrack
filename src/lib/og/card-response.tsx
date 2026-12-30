import "server-only";
import type { ReactElement } from "react";
import { ImageResponse } from "next/og";
import {
  SHARE_CARD_SIZE,
  ShareCard,
  artFor,
  type CardLook,
  type CardSize,
  type ShareCardData,
} from "@/lib/gamification/share-card";
import {
  GAMIFICATION_CACHE_TAG,
  profileCacheTagHeaders,
} from "@/lib/public-profile-tags";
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
  options: Options & { look?: CardLook } = {}
) {
  const { headers, look, ...size } = options;
  return cardResponse(
    <ShareCard
      data={data}
      look={look}
      art={await cardArt(artFor(data, look))}
      {...size}
    />,
    { headers, ...size }
  );
}

/**
 * How long a member's card is kept: a day plus a week stale. The tags purge it
 * sooner: with the nightly snapshot, when ranks move, and with the profile
 * when a setting changes or the account is deleted.
 */
export function memberCardHeaders(login: string, incomplete = false) {
  return {
    "Cache-Control": incomplete
      ? "public, max-age=60, s-maxage=300"
      : "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800",
    ...profileCacheTagHeaders([login], [GAMIFICATION_CACHE_TAG]),
  };
}

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live";

/**
 * "What's this dev's score?" as a static file, for people who aren't on
 * DevTrack. Scrapers walk the /top boards' 1,300 guest profiles and fetch each
 * one's card once, so caching never helped: every fetch drew a fresh PNG from
 * a GitHub lookup and the whole leaderboard, billed as Active CPU.
 *
 * Drawn by `node scripts/generate-share-art.mjs --guest-card`. Give a changed
 * picture a new name: chat apps keep a card for weeks under its address.
 */
const GUEST_CARD_PATH = "/og/whats-this-devs-score.png";

/**
 * The answer for everyone without a card of their own. Strangers and private
 * accounts must get the same one, down to the headers.
 */
export function guestCardRedirect(
  login: string | null,
  cacheControl = "public, max-age=300, s-maxage=86400"
) {
  return new Response(null, {
    status: 307,
    headers: {
      Location: new URL(GUEST_CARD_PATH, SITE_URL).toString(),
      // Temporary, so a guest who joins gets their own card once the CDN
      // copy expires; a day matches the member cards.
      "Cache-Control": cacheControl,
      ...profileCacheTagHeaders(login ? [login] : []),
    },
  });
}
