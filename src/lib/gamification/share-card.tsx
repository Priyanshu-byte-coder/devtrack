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
      /** A guest's would-be rank: they haven't joined, so it's an estimate. */
      estimated?: boolean;
    }
  /** On DevTrack, but without a rank to show. */
  | { state: "unranked"; login: string }
  /** Nobody in particular: also the answer for private and unknown names. */
  | { state: "guest" };

/** Pictures in public/og/art, all 960x840 and fading to the ground colour. */
export type CardArt =
  Tier | "ask" | "bit" | "climb" | "tower-cyan" | "tower-orange" | "year";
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

/** Font size to letter grid: Jersey 10 has 1400 units per em, 75 per pixel. */
const GRID = 75 / 1400;
const CAP_HEIGHT = 10 * GRID;

/** Width of a line of Jersey 10, as a share of its font size. */
export const textEms = (text: string) => blockTextWidth(text, 1) * GRID;

/** The largest font size up to `max` at which `text` fits in `width`. */
export function fitSize(text: string, width: number, max: number): number {
  return Math.min(max, Math.floor(width / textEms(text)));
}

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
        fontFamily: "Jersey 10",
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
      {BIT_TILE.map(({ color, d }) => (
        <path key={color} fill={color} d={d} />
      ))}
    </svg>
  );
}

/**
 * An @name as large as fits, on two lines when it would be too small on one.
 * GitHub names run to 39 characters.
 */
export function Name({
  login,
  width,
  max,
  center = false,
}: {
  login: string;
  width: number;
  max: number;
  center?: boolean;
}) {
  const name = `@${login}`;
  const lines =
    fitSize(name, width, max) < max * 0.62 ? splitName(name) : [name];
  const size = Math.min(...lines.map((line) => fitSize(line, width, max)));
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: center ? "center" : "flex-start",
        gap: Math.round(size * 0.24),
      }}
    >
      {lines.map((line) => (
        <Big key={line} size={size}>
          {line}
        </Big>
      ))}
    </div>
  );
}

/** Splits after the hyphen nearest the middle, or in the middle without one. */
function splitName(name: string): [string, string] {
  const middle = name.length / 2;
  let at = Math.round(middle);
  let nearest = Infinity;
  for (let i = 1; i < name.length - 1; i++) {
    const off = Math.abs(i + 1 - middle);
    if (name[i] === "-" && off < Math.min(nearest, middle / 2))
      [at, nearest] = [i + 1, off];
  }
  return [name.slice(0, at), name.slice(at)];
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
      style={{ position: "absolute", ...style }}
    />
  );
}

/** How tall the bar along the bottom is. */
export const barHeight = ({ height }: CardSize) =>
  Math.round(56 + (height - 400) * 0.1);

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
          height: height - bar,
        }}
      >
        {children}
      </div>
      <div
        style={{
          display: "flex",
          position: "absolute",
          left: 0,
          bottom: 0,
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
    <div style={{ display: "flex", padding: edge, background: frame }}>
      {/* eslint-disable-next-line @next/next/no-img-element -- rendered by Satori, not the browser */}
      <img src={src} width={size - edge * 2} height={size - edge * 2} alt="" />
    </div>
  );
}

type StatItem = {
  label: string;
  value: string;
  color?: string;
};

/** Numbers in a row, each with what it counts beneath it, as large as fits. */
function Stats({
  items,
  width,
  max,
}: {
  items: StatItem[];
  width: number;
  max: number;
}) {
  const [label, gap] = [0.6, 0.55];
  const ems = items.reduce(
    (sum, item) =>
      sum + Math.max(textEms(item.value), textEms(item.label) * label) + gap,
    -gap
  );
  const size = Math.min(max, Math.floor(width / ems));
  return (
    <div style={{ display: "flex", gap: Math.round(size * gap) }}>
      {items.map((item) => (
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
          <Big size={Math.round(size * label)} color={MUTED}>
            {item.label}
          </Big>
        </div>
      ))}
    </div>
  );
}

/** Text on one line in several colours, as large as fits. */
export function Line({
  parts,
  width,
  max,
}: {
  /** `scale` is the part's size next to the others. */
  parts: Array<{ text: string; color: string; scale: number; gap?: number }>;
  width: number;
  max: number;
}) {
  // Gaps are in ems of the largest text.
  const ems = parts.reduce(
    (sum, p) => sum + textEms(p.text) * p.scale + (p.gap ?? 0),
    0
  );
  const size = Math.min(max, Math.floor(width / ems));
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

/** Fills the space left, top line at the top and last line at the bottom. */
const COLUMN: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  flexGrow: 1,
  justifyContent: "space-between",
};

interface Layout {
  /** Where the words go. */
  box: { left: number; top: number; width: number; height: number };
  art: { height: number; style: CSSProperties };
  avatar: number;
  login: number;
  title: number;
  /** Zero when the rank joins the other numbers instead of its own line. */
  rank: number;
  stat: number;
  /** A square has its words above and below the picture. */
  split?: boolean;
}

/** One layout per shape: link preview, square post, README banner. */
function layoutFor(size: CardSize): Layout {
  const { width, height } = size;
  const bar = barHeight(size);
  const room = height - bar;
  const ratio = width / height;
  if (ratio < 1.3) {
    return {
      box: { left: 64, top: 60, width: width - 128, height: room - 112 },
      art: {
        height: Math.round(room * 0.56),
        style: { top: 14, right: -40 },
      },
      avatar: 112,
      login: 92,
      title: 250,
      rank: 136,
      stat: 84,
      split: true,
    };
  }
  const banner = ratio > 2.4;
  const art = Math.round(room * 1.03);
  // The picture runs off the right edge; the words stop where it starts.
  const over = banner ? 0 : Math.round(width * 0.065);
  const left = 48;
  return {
    box: {
      left,
      top: banner ? 32 : 46,
      width: Math.round(width - art * ART_RATIO + over - left),
      height: room - (banner ? 58 : 84),
    },
    art: { height: art, style: { right: -over, bottom: bar } },
    avatar: banner ? 68 : 96,
    login: banner ? 68 : 84,
    title: banner ? 190 : 280,
    rank: banner ? 0 : 140,
    stat: banner ? 88 : 72,
  };
}

/** Which picture a card needs. */
export function artFor(data: ShareCardData): CardArt {
  if (data.state === "ranked") return data.tier;
  return data.state === "unranked" ? "climb" : "ask";
}

export function ShareCard({
  data,
  art,
  avatar,
  ...size
}: Partial<CardSize> & {
  data: ShareCardData;
  /** Where the picture named by `artFor(data)` is: a data URI or a URL. */
  art?: string;
  avatar?: string;
}) {
  const card = { ...SHARE_CARD_SIZE, ...size };
  const { box, ...l } = layoutFor(card);
  const accent = data.state === "ranked" ? TIER_STYLE[data.tier].accent : CYAN;
  return (
    <Card
      {...card}
      accent={accent}
      ask="WHAT'S YOUR SCORE?"
      art={art && <Art src={art} {...l.art} />}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          position: "absolute",
          ...box,
        }}
      >
        {data.state === "guest" ? (
          <Lines
            lines={["WHAT'S", "THIS DEV'S", "SCORE?"]}
            width={box.width}
            height={box.height}
            colors={[WHITE, WHITE, CYAN]}
          />
        ) : (
          <div style={COLUMN}>
            <div style={{ display: "flex", alignItems: "center", gap: 22 }}>
              <Avatar
                login={data.login}
                size={l.avatar}
                frame={accent}
                src={avatar}
              />
              <Name
                login={data.login}
                width={box.width - l.avatar - 22}
                max={l.login}
              />
            </div>
            {data.state === "ranked" ? (
              <Ranked data={data} layout={l} width={box.width} />
            ) : (
              <Lines
                lines={["IS ON", "DEVTRACK"]}
                width={box.width}
                height={box.height - l.avatar - 48}
                colors={[WHITE, CYAN]}
              />
            )}
          </div>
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

function Ranked({
  data,
  layout: l,
  width,
}: {
  data: Extract<ShareCardData, { state: "ranked" }>;
  layout: Omit<Layout, "box" | "art">;
  width: number;
}) {
  const style = TIER_STYLE[data.tier];
  const tier = style.label.toUpperCase();
  const move = data.movement;
  const moved =
    move.kind === "up"
      ? { text: `+${move.places}`, color: GREEN }
      : move.kind === "down"
        ? { text: `-${move.places}`, color: RED }
        : move.kind === "new"
          ? { text: "NEW", color: GREEN }
          : null;
  const rank = `${data.estimated ? "~" : ""}#${fmt.format(data.rank)}`;
  const of = `OF ${fmt.format(data.total)}`;
  const score = fmt.format(data.scoreV2);
  const stats: StatItem[] = [
    ...(l.rank
      ? []
      : [
          { label: of, value: rank },
          { label: "SCORE", value: score, color: style.accent },
        ]),
    ...(
      [
        ["LEVEL", data.level],
        ["STREAK", data.streak],
        ["COMMITS", data.commits],
        ["PRS", data.prs],
      ] as const
    ).flatMap(([label, value]) =>
      value === null ? [] : [{ label, value: fmt.format(value) }]
    ),
  ];
  return (
    <div
      style={{
        ...COLUMN,
        gap: 34,
        justifyContent: l.split ? "flex-end" : "space-between",
        marginTop: l.split ? 0 : Math.round(l.avatar * 0.32),
      }}
    >
      <Big size={fitSize(tier, width, l.title)} color={style.accent}>
        {tier}
      </Big>
      {l.rank > 0 && (
        <Line
          width={width}
          max={l.rank}
          parts={[
            { text: rank, color: WHITE, scale: 1 },
            ...(moved ? [{ ...moved, scale: 0.5, gap: 0.12 }] : []),
            { text: of, color: MUTED, scale: 0.5, gap: 0.12 },
            { text: score, color: style.accent, scale: 1, gap: 0.4 },
            { text: "SCORE", color: MUTED, scale: 0.5, gap: 0.12 },
          ]}
        />
      )}
      <Stats items={stats} width={width} max={l.stat} />
    </div>
  );
}
