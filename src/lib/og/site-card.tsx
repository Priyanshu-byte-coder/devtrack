/**
 * The site's own share cards: what a shared DevTrack link shows when it isn't
 * a profile or a duel. Built from the parts in gamification/share-card.tsx
 * and rendered by next/og (Satori).
 */

import {
  Art,
  CYAN,
  Card,
  GREEN,
  Lines,
  SHARE_CARD_SIZE,
  WHITE,
  barHeight,
  textEms,
  type CardSize,
} from "@/lib/gamification/share-card";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";

const GOLD = TIER_STYLE.gold.accent;

interface PosterProps {
  lines: string[];
  colors: string[];
  accent: string;
  /** What the green bar says, and the address at its other end. */
  ask: string;
  where?: string;
  /** Where the picture is; it fills the right-hand side. */
  art?: string;
  /** How far the picture runs off the right edge, as a share of the width. */
  over?: number;
}

/** A few huge words beside one huge picture. */
function Poster({
  lines,
  colors,
  accent,
  ask,
  where,
  art,
  over = 0.06,
  ...size
}: PosterProps & Partial<CardSize>) {
  const card = { ...SHARE_CARD_SIZE, ...size };
  const bar = barHeight(card);
  const room = card.height - bar;
  const picture = Math.round(room * 1.03);
  const off = Math.round(card.width * over);
  const width = Math.round(card.width - picture * (960 / 840) + off - 56);
  return (
    <Card
      {...card}
      accent={accent}
      ask={ask}
      where={where}
      art={
        art && (
          <Art
            src={art}
            height={picture}
            style={{ right: -off, bottom: bar }}
          />
        )
      }
    >
      <div style={{ display: "flex", position: "absolute", left: 56, top: 40 }}>
        <Lines lines={lines} colors={colors} width={width} height={room - 80} />
      </div>
    </Card>
  );
}

/** The default card: the landing page's promise, for every page without its own. */
export function SiteCard({ art }: { art?: string }) {
  return (
    <Poster
      lines={["TURN YOUR", "GITHUB INTO", "A HIGH", "SCORE"]}
      colors={[WHITE, WHITE, GREEN, GREEN]}
      accent={GREEN}
      ask="WHAT'S YOUR SCORE?"
      art={art}
    />
  );
}

/** Year in Code's card: what a shared recap link shows in a feed. */
export function WrappedCard({ year, art }: { year: number; art?: string }) {
  return (
    <Poster
      lines={["YEAR", "IN CODE", String(year)]}
      colors={[WHITE, WHITE, GOLD]}
      accent={GOLD}
      ask="YOUR GITHUB WRAPPED"
      where="DEVTRACK.LIVE/WRAPPED"
      art={art}
      over={0.02}
    />
  );
}

/**
 * Breaks a title into the lines that let it be drawn largest: every number of
 * lines is tried, each packed as evenly as the words allow.
 */
export function titleLines(title: string, max = 5): string[] {
  const words = title.split(/\s+/).filter(Boolean);
  let best = [title];
  let bestSize = 0;
  for (let count = 1; count <= Math.min(max, words.length); count++) {
    const lines = pack(words, count);
    const widest = Math.max(...lines.map(textEms));
    // The same trade Lines makes: too wide or too tall, whichever comes first.
    const size = Math.min(620 / widest, 470 / (lines.length * 0.72));
    if (size > bestSize) [best, bestSize] = [lines, size];
  }
  return best;
}

/** The narrowest way to put `words` on at most `count` lines. */
function pack(words: string[], count: number): string[] {
  const fill = (width: number) => {
    const lines: string[] = [];
    for (const word of words) {
      const last = lines[lines.length - 1];
      if (last !== undefined && textEms(`${last} ${word}`) <= width)
        lines[lines.length - 1] = `${last} ${word}`;
      else lines.push(word);
    }
    return lines;
  };
  let width = Math.max(...words.map(textEms));
  let lines = fill(width);
  while (lines.length > count) lines = fill((width += 0.1));
  return lines;
}

/** A titled card, e.g. one per guide. */
export function TitledCard({
  title,
  where,
  art,
}: {
  title: string;
  where: string;
  art?: string;
}) {
  const lines = titleLines(title.toUpperCase());
  return (
    <Poster
      lines={lines}
      colors={lines.map(() => WHITE)}
      accent={CYAN}
      ask="READ THE GUIDE"
      where={where}
      art={art}
      over={0.12}
    />
  );
}
