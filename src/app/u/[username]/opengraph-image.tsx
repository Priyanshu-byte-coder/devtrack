import { normalizeGitHubUsername } from "@/lib/validate-github-username";
import { getRankRow } from "@/lib/gamification/live-rank";
import { getPublicWidgetsForLogin } from "@/lib/gamification/queries";
import { isStatPublic } from "@/lib/gamification/stat-visibility";
import { getRegistration } from "@/lib/guest-profile";
import { profileCacheTagHeaders } from "@/lib/public-profile-tags";
import { rankMovement } from "@/lib/gamification/ranking";
import {
  SHARE_CARD_SIZE,
  type ShareCardData,
} from "@/lib/gamification/share-card";
import { shareCardResponse } from "@/lib/og/card-response";

export const runtime = "nodejs";
export const alt = "DevTrack rank card";
export const size = SHARE_CARD_SIZE;
export const contentType = "image/png";
// Built from cached snapshot reads, not live GitHub calls, so it renders fast
// enough for link-preview crawlers and can be cached between shares.
export const revalidate = 1800;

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

/** Members get their card; everyone else gets the static one. */
type CardSource = ShareCardData & {
  /** A read failed and stats were left out: don't keep the card for long. */
  incomplete?: boolean;
};

async function cardData(rawLogin: string): Promise<CardSource> {
  const login = normalizeGitHubUsername(rawLogin);
  if (!login) return { state: "guest" };

  const row = await getRankRow(login, "all");
  if (row) {
    // Without an answer, hide every stat the member could have hidden.
    const widgets = await getPublicWidgetsForLogin(login).catch(() => null);
    const shown = (stat: "streak" | "commits" | "prs" | "level") =>
      isStatPublic(stat, widgets ?? []) ? row[stat] : null;
    return {
      incomplete: widgets === null,
      state: "ranked",
      login,
      rank: row.rank,
      total: row.total,
      tier: row.tier,
      scoreV2: row.scoreV2,
      level: shown("level"),
      movement: rankMovement(
        row.rank,
        row.previousRank ?? undefined,
        row.hasPrevious
      ),
      streak: shown("streak"),
      commits: shown("commits"),
      prs: shown("prs"),
    };
  }

  // Public but not on the leaderboard: name and avatar, no stats. A private
  // account gets exactly what a stranger's name gets, so neither the picture
  // nor the response confirms that it exists.
  const registration = await getRegistration(login).catch(() => undefined);
  if (registration?.isPublic) return { state: "unranked", login };
  return { state: "guest", incomplete: registration === undefined };
}

export default async function Image({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  const data = await cardData(username);
  // Kept for a day plus a week stale: the tag lets a settings change or an
  // account deletion purge the card along with the profile.
  const login = normalizeGitHubUsername(username);
  const tags = profileCacheTagHeaders(login ? [login] : []);
  if (data.state === "guest") {
    return new Response(null, {
      status: 307,
      headers: {
        Location: new URL(GUEST_CARD_PATH, SITE_URL).toString(),
        // Temporary, so a guest who joins gets their own card once the CDN
        // copy expires; a day matches the member cards below.
        "Cache-Control": data.incomplete
          ? "public, max-age=60, s-maxage=300"
          : "public, max-age=300, s-maxage=86400",
        ...tags,
      },
    });
  }
  return shareCardResponse(data, {
    // `revalidate` above doesn't reach the CDN for a dynamic segment, so
    // without this every profile view and link preview drew a fresh PNG.
    // Ranks move once a day with the nightly snapshot, so a day is safe, and
    // crawlers fetch a card for every profile they visit.
    headers: {
      "Cache-Control": data.incomplete
        ? "public, max-age=60, s-maxage=300"
        : "public, max-age=300, s-maxage=86400, stale-while-revalidate=604800",
      ...tags,
    },
  });
}
