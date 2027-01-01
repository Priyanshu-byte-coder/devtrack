/**
 * A share card somebody made for themselves, as text: `<size>-<scene>-<accent>-<stats>`,
 * for example `wide-rocket-pink-score.streak.commits.prs`. It names the card's
 * image (/api/badge/card/<login>/<spec>) and link (/u/<login>?card=<spec>).
 *
 * Every card has exactly one spelling, so the CDN never keeps the same picture
 * under two addresses, and the number of addresses is fixed. The names below
 * are in people's READMEs: add new ones, never rename or remove any.
 */

import type { CardArt, CardSize } from "./share-card";
import type { Tier } from "./scoring";
import { isStatPublic } from "./stat-visibility";

export const CARD_SIZES = {
  wide: { width: 1200, height: 630 },
  square: { width: 1080, height: 1080 },
  /** Instagram stories and WhatsApp statuses. */
  story: { width: 1080, height: 1920 },
  readme: { width: 1200, height: 400 },
} as const satisfies Record<string, CardSize>;
export type CardShape = keyof typeof CARD_SIZES;

/** What stands behind the numbers. */
export const CARD_SCENES = ["trophy", "pyramid", "rocket", "arcade"] as const;
export type CardScene = (typeof CARD_SCENES)[number];

/** `tier` is the member's own tier colour, which changes as they climb. */
export const CARD_ACCENTS = {
  tier: null,
  cyan: "#22d8ff",
  green: "#2fe06a",
  orange: "#ff7a2a",
  pink: "#ff5fae",
} as const;
export type CardAccent = keyof typeof CARD_ACCENTS;

/** In the order they stand on a card. The rank is on every card. */
export const CARD_STATS = [
  "score",
  "streak",
  "commits",
  "prs",
  "reviews",
  "level",
  "opensource",
  "badges",
] as const;
export type CardStat = (typeof CARD_STATS)[number];

/** As many as fit at a readable size on every shape. */
export const MAX_CARD_STATS = 4;

export interface CardSpec {
  size: CardShape;
  scene: CardScene;
  accent: CardAccent;
  /** One to four of them, in catalog order. */
  stats: readonly CardStat[];
}

export function formatCardSpec(spec: CardSpec): string {
  const stats = CARD_STATS.filter((stat) => spec.stats.includes(stat));
  return [spec.size, spec.scene, spec.accent, stats.join(".")].join("-");
}

const has = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value);

/** The card a text names, or null when it isn't exactly how we spell one. */
export function parseCardSpec(text: unknown): CardSpec | null {
  if (typeof text !== "string" || text.length > 80) return null;
  const [size, scene, accent, list] = text.split("-");
  if (!list || !Object.hasOwn(CARD_SIZES, size) || !has(CARD_SCENES, scene))
    return null;
  if (!Object.hasOwn(CARD_ACCENTS, accent)) return null;
  const stats = list.split(".");
  if (stats.length > MAX_CARD_STATS) return null;
  const spec: CardSpec = {
    size: size as CardShape,
    scene,
    accent: accent as CardAccent,
    stats: CARD_STATS.filter((stat) => stats.includes(stat)),
  };
  return formatCardSpec(spec) === text ? spec : null;
}

/** False for the ones the member's settings keep off their public pages. */
export function isCardStatPublic(
  stat: CardStat,
  widgets: readonly string[]
): boolean {
  // Everyone's score is on the leaderboard, and only public badges count.
  return stat === "score" || stat === "badges" || isStatPublic(stat, widgets);
}

/** What a card shows until its owner chooses: the first four they have. */
export function defaultCardStats(has: (stat: CardStat) => boolean): CardStat[] {
  const order: CardStat[] = [
    "score",
    "streak",
    "commits",
    "prs",
    "level",
    "reviews",
    "badges",
    "opensource",
  ];
  const first = order.filter(has).slice(0, MAX_CARD_STATS);
  return CARD_STATS.filter((stat) => first.includes(stat));
}

/** The picture for a scene; the last two are drawn once per colour. */
export function cardArtFor(
  { scene, accent }: Pick<CardSpec, "scene" | "accent">,
  tier: Tier | null
): CardArt {
  if (scene === "trophy" && tier) return tier;
  if (scene === "trophy" || scene === "pyramid") return "climb";
  return `${scene}-${accent === "tier" ? (tier ?? "cyan") : accent}`;
}
