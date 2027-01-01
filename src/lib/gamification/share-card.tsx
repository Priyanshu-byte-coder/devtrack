/**
 * The share card a profile link shows on X, LinkedIn, Slack, Discord and
 * WhatsApp, and the parts every other card is built from.
 *
 * Cards are read in a phone chat about 300px wide, so there are few words and
 * all of them are large. Every part takes the card's width and height: the
 * link card is 1200x630, and the same card can be drawn as a square or a
 * README banner.
 *
 * Rendered by next/og (Satori): flexbox only, and every element with more
 * than one child needs display:flex. Pictures and fonts come from
 * lib/og/card-files.ts; the block art is drawn by scripts/generate-share-art.mjs.
 */

import type { CSSProperties, ReactNode } from "react";
import { BIT_TILE } from "./bit-tile";
import { blockTextWidth } from "./block-font";
import { TIER_STYLE } from "./tier-palette";
import {
  CARD_ACCENTS,
  cardArtFor,
  defaultCardStats,
  type CardAccent,
  type CardScene,
  type CardStat,
} from "./card-spec";
import type { Tier } from "./scoring";
import type { RankMovement } from "./ranking";

export interface CardSize {
  width: number;
  height: number;
}

export const SHARE_CARD_SIZE: CardSize = { width: 1200, height: 630 };

export type ShareCardData =
  | {
      state: "ranked";
      login: string;
      rank: number;
      total: number;
      tier: Tier;
      scoreV2: number;
      level: number | null;
      movement: RankMovement;
      /** Null for the ones the member hides. */
      streak: number | null;
      commits: number | null;
      prs: number | null;
      /** Only read for cards that show them. */
      reviews?: number | null;
      opensource?: number | null;
      badges?: number | null;
      /** A guest's would-be rank: they haven't joined, so it's an estimate. */
      estimated?: boolean;
    }
  /** On DevTrack, but without a rank to show. */
  | { state: "unranked"; login: string }
  /** Someone who hasn't joined, on their own page: their rank is locked. */
  | { state: "locked"; login: string }
  /** Nobody in particular: also the answer for private and unknown names. */
  | { state: "guest" };

/** Pictures in public/og/art, all 960x840 and fading to the ground colour. */
export type CardArt =
  | Tier
  | "ask"
  | "bit"
  | "climb"
  | "tower-cyan"
  | "tower-orange"
  | "year"
  | `${"rocket" | "arcade"}-${Tier | Exclude<CardAccent, "tier">}`;
const ART_RATIO = 960 / 840;

export const CARD_GROUND = "#020204";
export const MUTED = "#a7b2cc";
export const WHITE = "#f5f7fb";
export const CYAN = "#22d8ff";
export const ORANGE = "#ff7a2a";
export const GREEN = "#2fe06a";
const RED = "#ff5c74";
const INK = "#03140a";

const fmt = new Intl.NumberFormat("en-US");

/** A number from ten thousand up in few letters, never rounded up: 123K. */
function short(value: number): string {
  if (value < 10_000) return fmt.format(value);
  return value < 1_000_000
    ? `${Math.floor(value / 1000)}K`
    : `${Math.floor(value / 100_000) / 10}M`;
}

/** Font size to letter grid: Jersey 10 has 1400 units per em, 75 per pixel. */
const GRID = 75 / 1400;
const CAP_HEIGHT = 10 * GRID;

/** Width of a line of Jersey 10, as a share of its font size. */
export const textEms = (text: string) => blockTextWidth(text, 1) * GRID;

/** The largest font size up to `max` at which `text` fits in `width`. */
export function fitSize(text: string, width: number, max: number): number {
  return Math.min(max, Math.floor(width / textEms(text)));
}

/**
 * The smallest font size for a card's facts: with the card shrunk to 300px
 * wide in a chat, capitals are still about 8px tall. A fact that would need
 * smaller text is left out.
 */
export const minText = ({ width }: Pick<CardSize, "width">) =>
  Math.ceil(width * 0.047);

/** One line of Jersey 10, in a box exactly as tall as its capitals. */
export function Big({
  children,
  size,
  color = WHITE,
  style,
}: {
  children: string;
  size: number;
  color?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        height: Math.round(size * CAP_HEIGHT),
        // Quoted: a name with a loose number in it is no valid CSS, and the
        // studio's preview draws this in a browser.
        fontFamily: '"Jersey 10"',
        fontSize: size,
        lineHeight: 1,
        whiteSpace: "nowrap",
        color,
        ...style,
      }}
    >
      {children}
    </div>
  );
}

/** Bit's face on his yellow tile, the site's icon (public/favicon.svg). */
export function BitTile({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16">
      {BIT_TILE.map(({ color, d }, i) => (
        <path key={i} fill={color} d={d} />
      ))}
    </svg>
  );
}

/** Space between the lines of a name, as a share of its font size. */
const NAME_GAP = 0.24;

/**
 * An @name as large as fits, on two or three lines when that makes it clearly
 * larger. GitHub names run to 39 characters.
 */
export function Name({
  login,
  width,
  height,
  max,
  center = false,
}: {
  login: string;
  width: number;
  height: number;
  max: number;
  center?: boolean;
}) {
  let lines = [`@${login}`];
  let size = fitSize(lines[0], width, max);
  for (const count of [2, 3]) {
    const split = splitName(`@${login}`, count);
    const fits = Math.min(
      ...split.map((line) => fitSize(line, width, max)),
      Math.floor(height / (CAP_HEIGHT * count + NAME_GAP * (count - 1)))
    );
    if (fits > size * 1.2) [lines, size] = [split, fits];
  }
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: center ? "center" : "flex-start",
        gap: Math.round(size * NAME_GAP),
      }}
    >
      {lines.map((line, i) => (
        <Big key={i} size={size}>
          {line}
        </Big>
      ))}
    </div>
  );
}

/** Cuts a name into even pieces, after a hyphen where one is close enough. */
function splitName(name: string, count: number): string[] {
  if (count === 1 || name.length < count * 2) return [name];
  const even = name.length / count;
  let at = Math.round(even);
  let nearest = even / 2;
  for (let i = 1; i < name.length - 1; i++) {
    const off = Math.abs(i + 1 - even);
    if (name[i] === "-" && off <= nearest) [at, nearest] = [i + 1, off];
  }
  return [name.slice(0, at), ...splitName(name.slice(at), count - 1)];
}

/** A picture of blocks, `height` tall. */
export function Art({
  src,
  height,
  style,
}: {
  src: string;
  height: number;
  style: CSSProperties;
}) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser
    <img
      src={src}
      width={Math.round(height * ART_RATIO)}
      height={height}
      alt=""
      loading="lazy"
      style={{ position: "absolute", ...style }}
    />
  );
}

/** How tall the bar along the bottom is. */
export const barHeight = ({ height }: CardSize) =>
  Math.round(68 + (height - 400) * 0.048);

const isStory = ({ width, height }: CardSize) => height > width * 1.5;

/**
 * Instagram and WhatsApp lay their own buttons over the top and the bottom of
 * a story, so a tall card keeps its words between these two.
 */
const storyTop = ({ height }: CardSize) => Math.round(height * 0.125);
const floorHeight = (size: CardSize) =>
  isStory(size) ? Math.round(size.height * 0.13) : 0;

/** Rows of blocks under a story's bar, fewer lit the further down. */
function Floor({ width, height }: CardSize) {
  const [cols, rows] = [12, 3];
  const [w, h] = [width / cols, height / rows];
  const lit = [
    [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1],
    [1, 1, 0, 1, 1, 0, 1, 1, 1, 0, 1, 1],
    [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0],
  ];
  const d = lit
    .flatMap((row, y) =>
      row.map((on, x) =>
        on ? `M${x * w + 5} ${y * h + 10}h${w - 10}v${h - 10}h${10 - w}z` : ""
      )
    )
    .join("");
  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      style={{ position: "absolute", left: 0, bottom: 0 }}
    >
      <path d={d} fill="#0f5a31" />
    </svg>
  );
}

/**
 * The card itself: near-black ground, pictures behind, a lit pixel outline,
 * and the green bar that says what to do next and where.
 */
export function Card({
  width,
  height,
  accent,
  art,
  ask,
  where = "DEVTRACK.LIVE",
  children,
}: CardSize & {
  accent: string;
  /** Pictures, drawn behind everything. */
  art?: ReactNode;
  ask: string;
  where?: string;
  children: ReactNode;
}) {
  const bar = barHeight({ width, height });
  const floor = floorHeight({ width, height });
  const [w, h, s] = [width, height, 8];
  const tile = Math.round(bar * 0.72);
  const text = Math.min(
    Math.round(bar * 0.82),
    Math.floor((w - s * 10 - tile - 64) / (textEms(ask) + textEms(where)))
  );
  // Outer edge, then the inner one with its corners stepped in twice.
  const outline =
    `M0 0h${w}v${h}h${-w}z` +
    `M${s * 3} ${s}v${s}h${-s}v${s}h${-s}v${h - s * 6}h${s}v${s}h${s}v${s}` +
    `h${w - s * 6}v${-s}h${s}v${-s}h${s}v${-(h - s * 6)}h${-s}v${-s}h${-s}v${-s}z`;
  return (
    <div
      style={{
        display: "flex",
        position: "relative",
        width,
        height,
        overflow: "hidden",
        background: CARD_GROUND,
        fontFamily: "Chakra Petch",
        color: WHITE,
      }}
    >
      {art}
      <div
        style={{
          display: "flex",
          position: "absolute",
          top: 0,
          left: 0,
          width,
          height: height - bar - floor,
        }}
      >
        {children}
      </div>
      {floor > 0 && <Floor width={width} height={floor} />}
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: 0,
          bottom: floor,
          width,
          height: bar,
          padding: `0 ${s * 5}px`,
          alignItems: "center",
          justifyContent: "space-between",
          background: GREEN,
        }}
      >
        <Big size={text} color={INK}>
          {ask}
        </Big>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <BitTile size={tile} />
          <Big size={text} color={INK}>
            {where}
          </Big>
        </div>
      </div>
      <svg
        width={w}
        height={h}
        viewBox={`0 0 ${w} ${h}`}
        style={{ position: "absolute", top: 0, left: 0 }}
      >
        <path d={outline} fill={accent} fillRule="evenodd" />
      </svg>
    </div>
  );
}

export function Avatar({
  login,
  size,
  frame,
  src = `https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=440`,
}: {
  login: string;
  size: number;
  frame: string;
  src?: string;
}) {
  const edge = Math.max(4, Math.round(size / 24));
  return (
    <div
      style={{
        display: "flex",
        flexShrink: 0,
        width: size,
        height: size,
        padding: edge,
        background: frame,
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser */}
      <img
        src={src}
        width={size - edge * 2}
        height={size - edge * 2}
        alt=""
        loading="lazy"
      />
    </div>
  );
}

type StatItem = {
  label: string;
  value: string;
  color?: string;
};

/** Label size and gap in a row of numbers, as a share of the numbers' size. */
const [STAT_LABEL, STAT_GAP] = [0.8, 0.42];

function statSize(items: StatItem[], width: number, max: number): number {
  const ems = items.reduce(
    (sum, { value, label }) =>
      sum + Math.max(textEms(value), textEms(label) * STAT_LABEL) + STAT_GAP,
    -STAT_GAP
  );
  return Math.min(max, Math.floor(width / ems));
}

/**
 * Numbers in a row, each with what it counts beneath it, as large as fits.
 * `choices` runs from the longest way to write them to the shortest: the first
 * with no label below `min` is drawn.
 */
export function Stats({
  choices,
  width,
  max,
  min,
}: {
  choices: StatItem[][];
  width: number;
  max: number;
  min: number;
}) {
  const shown =
    choices.find(
      (items) => Math.round(statSize(items, width, max) * STAT_LABEL) >= min
    ) ?? choices[choices.length - 1];
  if (shown.length === 0) return null;
  const size = statSize(shown, width, max);
  return (
    <div style={{ display: "flex", gap: Math.round(size * STAT_GAP) }}>
      {shown.map((item) => (
        <div
          key={item.label}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: Math.round(size * 0.21),
          }}
        >
          <Big size={size} color={item.color}>
            {item.value}
          </Big>
          <Big size={Math.round(size * STAT_LABEL)} color={MUTED}>
            {item.label}
          </Big>
        </div>
      ))}
    </div>
  );
}

/** `scale` is the part's size next to the others; gaps are in ems. */
type LinePart = { text: string; color: string; scale: number; gap?: number };

/**
 * Text on one line in several colours, as large as fits. `choices` runs from
 * the most to say to the least: the first with no text below `min` is drawn.
 */
export function Line({
  choices,
  width,
  max,
  min,
}: {
  choices: LinePart[][];
  width: number;
  max: number;
  min: number;
}) {
  const sizeOf = (parts: LinePart[]) => {
    const ems = parts.reduce(
      (sum, p) => sum + textEms(p.text) * p.scale + (p.gap ?? 0),
      0
    );
    return Math.min(max, Math.floor(width / ems));
  };
  const parts =
    choices.find((option) => {
      const size = sizeOf(option);
      return option.every((p) => Math.round(size * p.scale) >= min);
    }) ?? choices[choices.length - 1];
  const size = sizeOf(parts);
  return (
    <div style={{ display: "flex", alignItems: "flex-end" }}>
      {parts.map((p) => (
        <Big
          key={p.text}
          size={Math.round(size * p.scale)}
          color={p.color}
          style={{ marginLeft: Math.round(size * (p.gap ?? 0)) }}
        >
          {p.text}
        </Big>
      ))}
    </div>
  );
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

interface Layout {
  /** Face and name; the name goes under the face when `stacked`. */
  who: Box & { avatar: number; name: number; stacked?: boolean };
  /** Everything else. Never reaches into the picture. */
  words: Box;
  /** The picture. */
  art: Omit<Box, "width">;
  title: number;
  /** Zero when the rank stands beside the tier instead of on its own line. */
  rank: number;
  stat: number;
}

/** One layout per shape: link preview, square post, story, README banner. */
function layoutFor(size: CardSize, state: ShareCardData["state"]): Layout {
  const { width, height } = size;
  const room = height - barHeight(size) - floorHeight(size);
  const ratio = width / height;
  if (isStory(size)) {
    // Face and name, then the picture, then the words.
    const left = Math.round(width * 0.07);
    const top = storyTop(size);
    const face = Math.round(width * 0.16);
    const artTop = top + face + 10;
    const words = room - Math.round(height * 0.255);
    const art = words - artTop - 24;
    const inner = width - left * 2;
    return {
      who: {
        left,
        top,
        width: inner,
        height: face,
        avatar: face,
        name: Math.round(width * 0.12),
      },
      words: {
        left,
        top: words,
        width: inner,
        height: room - words - Math.round(height * 0.025),
      },
      art: {
        left: Math.round((width - art * ART_RATIO) / 2),
        top: artTop,
        height: art,
      },
      title: Math.round(width * 0.27),
      rank: Math.round(width * 0.14),
      stat: Math.round(width * 0.09),
    };
  }
  if (ratio < 1.3) {
    // The picture on top, the words under it. With nobody to name, the
    // picture has the top to itself.
    const guest = state === "guest";
    const left = Math.round(width * 0.06);
    const art = Math.round(room * (guest ? 0.65 : 0.54));
    const artWidth = Math.round(art * ART_RATIO);
    const artLeft = guest
      ? Math.round((width - artWidth) / 2)
      : width - artWidth + Math.round(width * 0.037);
    const top = art + Math.round(room * 0.03);
    return {
      who: {
        left,
        top: left,
        width: artLeft - left - 14,
        height: art - left,
        avatar: Math.round(width * 0.2),
        name: Math.round(width * 0.085),
        stacked: true,
      },
      words: {
        left,
        top,
        width: width - left * 2,
        height: room - top - Math.round(room * 0.05),
      },
      art: { left: artLeft, top: Math.round(room * 0.012), height: art },
      title: Math.round(width * 0.235),
      rank: Math.round(width * 0.126),
      stat: Math.round(width * 0.09),
    };
  }
  const banner = ratio > 2.4;
  const art = Math.round(room * 1.03);
  // The picture runs off the right edge; the words stop where it starts.
  const over = banner ? 0 : Math.round(width * 0.065);
  const artLeft = Math.round(width - art * ART_RATIO + over);
  const left = 48;
  const top = banner ? 32 : 46;
  const avatar = banner ? 64 : 96;
  const under = state === "guest" ? 0 : avatar + (banner ? 18 : 30);
  const column = { left, width: artLeft - left - 14 };
  return {
    who: { ...column, top, height: avatar, avatar, name: banner ? 68 : 84 },
    words: {
      ...column,
      top: top + under,
      height: room - top - under - (banner ? 24 : 38),
    },
    art: { left: artLeft, top: room - art, height: art },
    title: banner ? 166 : 280,
    rank: banner ? 0 : 130,
    stat: banner ? 72 : 74,
  };
}

/** What its owner chose for a card. */
export interface CardLook {
  scene: CardScene;
  accent: CardAccent;
  stats: readonly CardStat[];
}

/** Which picture a card needs. */
export function artFor(data: ShareCardData, look?: CardLook): CardArt {
  if (data.state === "guest" || data.state === "locked") return "ask";
  return cardArtFor(
    look ?? { scene: "trophy", accent: "tier" },
    data.state === "ranked" ? data.tier : null
  );
}

export function ShareCard({
  data,
  look,
  art,
  avatar,
  ...size
}: Partial<CardSize> & {
  data: ShareCardData;
  look?: CardLook;
  /** Where the picture named by `artFor(data, look)` is: a data URI or a URL. */
  art?: string;
  avatar?: string;
}) {
  const card = { ...SHARE_CARD_SIZE, ...size };
  const l = layoutFor(card, data.state);
  const { avatar: face, name, stacked, ...who } = l.who;
  const accent =
    CARD_ACCENTS[look?.accent ?? "tier"] ??
    (data.state === "ranked" ? TIER_STYLE[data.tier].accent : CYAN);
  const gap = Math.round(face * (stacked ? 0.14 : 0.23));
  return (
    <Card
      {...card}
      accent={accent}
      ask="WHAT'S YOUR SCORE?"
      art={
        art && (
          <Art
            src={art}
            height={l.art.height}
            style={{ left: l.art.left, top: l.art.top }}
          />
        )
      }
    >
      {data.state !== "guest" && (
        <div
          style={{
            display: "flex",
            flexDirection: stacked ? "column" : "row",
            alignItems: stacked ? "flex-start" : "center",
            gap,
            position: "absolute",
            ...who,
          }}
        >
          <Avatar login={data.login} size={face} frame={accent} src={avatar} />
          <Name
            login={data.login}
            width={stacked ? who.width : who.width - face - gap}
            height={stacked ? who.height - face - gap : who.height}
            max={name}
          />
        </div>
      )}
      <div style={{ display: "flex", position: "absolute", ...l.words }}>
        {data.state === "ranked" ? (
          <Ranked
            data={data}
            stats={look?.stats}
            accent={accent}
            layout={l}
            min={minText(card)}
          />
        ) : data.state !== "guest" ? (
          <Lines
            lines={
              data.state === "locked" ? ["RANK", "#?"] : ["IS ON", "DEVTRACK"]
            }
            width={l.words.width}
            height={l.words.height}
            colors={[WHITE, accent]}
          />
        ) : (
          <Lines
            lines={
              stacked
                ? ["WHAT'S THIS", "DEV'S SCORE?"]
                : ["WHAT'S", "THIS DEV'S", "SCORE?"]
            }
            width={l.words.width}
            height={l.words.height}
            colors={stacked ? [WHITE, CYAN] : [WHITE, WHITE, CYAN]}
          />
        )}
      </div>
    </Card>
  );
}

/** A few words filling the space they have, one line each. */
export function Lines({
  lines,
  width,
  height,
  colors = [],
  max = 400,
}: {
  lines: string[];
  width: number;
  height: number;
  colors?: string[];
  max?: number;
}) {
  // Letters are a little over half as tall as the font size; leave a third of
  // that again between lines.
  const size = Math.min(
    ...lines.map((line) => fitSize(line, width, max)),
    Math.floor(height / (CAP_HEIGHT * (lines.length + (lines.length - 1) / 3)))
  );
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: Math.round((size * CAP_HEIGHT) / 3),
        height,
      }}
    >
      {lines.map((line, i) => (
        <Big key={line} size={size} color={colors[i]}>
          {line}
        </Big>
      ))}
    </div>
  );
}

/** What each number is called on a card. */
const STAT_LABELS: Record<CardStat, string> = {
  score: "SCORE",
  streak: "STREAK",
  commits: "COMMITS",
  prs: "PRS",
  reviews: "REVIEWS",
  level: "LEVEL",
  opensource: "OSS PRS",
  badges: "BADGES",
};

type RankedData = Extract<ShareCardData, { state: "ranked" }>;

/** A number on a ranked card; null when it is hidden or not known. */
export function statValue(data: RankedData, stat: CardStat): number | null {
  return stat === "score" ? data.scoreV2 : (data[stat] ?? null);
}

function Ranked({
  data,
  stats = defaultCardStats((stat) => statValue(data, stat) !== null),
  accent,
  layout: l,
  min,
}: {
  data: RankedData;
  stats?: readonly CardStat[];
  accent: string;
  layout: Layout;
  min: number;
}) {
  const { width, height } = l.words;
  const tier = TIER_STYLE[data.tier].label.toUpperCase();
  const move = data.movement;
  const moved =
    move.kind === "up"
      ? { text: `+${fmt.format(move.places)}`, color: GREEN }
      : move.kind === "down"
        ? { text: `-${fmt.format(move.places)}`, color: RED }
        : move.kind === "new"
          ? { text: "NEW", color: GREEN }
          : null;
  const rank = {
    text: `${data.estimated ? "~" : ""}#${fmt.format(data.rank)}`,
    color: WHITE,
    scale: 1,
  };
  const small = { scale: 0.6, gap: 0.12 };
  const total = {
    text: `OF ${fmt.format(data.total)}`,
    color: MUTED,
    ...small,
  };
  const chosen = stats.flatMap((stat) => {
    const value = statValue(data, stat);
    return value === null ? [] : [{ label: STAT_LABELS[stat], value }];
  });
  const written = (write: (value: number) => string) =>
    chosen.map(({ label, value }, i): StatItem => ({
      label,
      value: write(value),
      color: i === 0 ? accent : undefined,
    }));
  const [full, compact] = [written(fmt.format), written(short)];
  // A banner has no room for a third line, unless there are no numbers.
  const ownLine = l.rank || (full.length === 0 ? Math.round(height * 0.55) : 0);
  // Next to the rank: the first number, and more about the rank while it can
  // all be read.
  const rankLine = (
    [first]: StatItem[],
    more: LinePart[] = [],
    label = small
  ): LinePart[] => [
    rank,
    ...more,
    ...(first
      ? [
          { text: first.value, color: accent, scale: 1, gap: 0.4 },
          { text: first.label, color: MUTED, ...label },
        ]
      : []),
  ];
  const moves = moved ? [{ ...moved, ...small }] : [];
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        width,
        height,
      }}
    >
      {/* No fragments: the card renderer lays them out as one box. */}
      {ownLine > 0 ? (
        <Big size={fitSize(tier, width, l.title)} color={accent}>
          {tier}
        </Big>
      ) : (
        <Line
          width={width}
          max={l.title}
          min={min}
          choices={[[{ ...total, scale: 0.44 }], []].map((more) => [
            { text: tier, color: accent, scale: 1 },
            { ...rank, gap: 0.26 },
            ...more,
          ])}
        />
      )}
      {ownLine > 0 && (
        <Line
          width={width}
          // With no more numbers below it, it takes their place.
          max={full.length > 1 || !l.rank ? ownLine : Math.round(l.rank * 1.5)}
          min={min}
          choices={[
            ...(moved ? [rankLine(full, [...moves, total])] : []),
            rankLine(full, [total]),
            ...(moved ? [rankLine(full, moves)] : []),
            rankLine(full),
            rankLine(compact),
            rankLine(compact, [], { scale: 0.7, gap: 0.1 }),
          ]}
        />
      )}
      <Stats
        choices={[full, compact].map((all) => all.slice(ownLine > 0 ? 1 : 0))}
        width={width}
        max={l.stat}
        min={min}
      />
    </div>
  );
}
