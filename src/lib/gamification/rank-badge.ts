/**
 * The README rank badge: the tier's trophy, the rank in huge numbers, then
 * the board, tier and level.
 *
 * Pure: data in, SVG string out. Drawing primitives are in pixel-badge.ts.
 */

import { blockTextWidth } from "./block-font";
import {
  BADGE_HEIGHT as H,
  DOWN,
  ICON,
  MUTED,
  NUMBER_TOP,
  UP,
  WHITE,
  bar,
  column,
  frame,
  messageBadge,
  sheen,
  text,
  wrap,
  type Word,
} from "./pixel-badge";
import { trophyColours, trophyPaths } from "./trophy-sprite";
import { TIER_STYLE } from "./tier-palette";
import type { Tier } from "./scoring";
import type { RankMovement } from "./ranking";

export type BadgeBoard = "all" | "month" | "week";

export type RankBadgeData =
  | {
      state: "ranked";
      board: BadgeBoard;
      rank: number;
      total: number;
      tier: Tier;
      scoreV2: number;
      level: number | null;
      /** Progress to the next level, 0..1, when known. */
      levelProgress: number | null;
      movement: RankMovement;
    }
  | { state: "unranked" }
  /** The rank couldn't be read; says so instead of "not ranked yet". */
  | { state: "error" };

const BOARD_LABEL: Record<BadgeBoard, string> = {
  all: "GLOBAL",
  month: "SEASON",
  week: "THIS WEEK",
};

function movementWord(move: RankMovement): Word[] {
  if (move.kind === "up") return [{ text: `\u25b2${move.places}`, color: UP }];
  if (move.kind === "down")
    return [{ text: `\u25bc${move.places}`, color: DOWN }];
  return move.kind === "new" ? [{ text: "NEW", color: UP }] : [];
}

export function renderRankBadge(data: RankBadgeData): string {
  if (data.state === "unranked")
    return messageBadge({
      message: "NOT RANKED YET",
      title: "DevTrack: not ranked yet",
    });
  if (data.state === "error")
    return messageBadge({
      message: "RANK UNAVAILABLE",
      title: "DevTrack: rank unavailable",
    });

  const style = TIER_STYLE[data.tier];
  const metal = trophyColours(data.tier);
  // A black outline would vanish into the panel, handles and all.
  const trophy = trophyPaths({ ...metal, O: metal.S }, 11, 5, 3)
    .map(({ fill, d }) => `<path d="${d}" fill="${fill}"/>`)
    .join("");

  const rank = `#${data.rank}`;
  const boardX = ICON + blockTextWidth(rank, 4) + 12;
  const board = column(
    boardX,
    [{ text: "DEVTRACK", color: MUTED }],
    [
      { text: BOARD_LABEL[data.board], color: WHITE },
      ...movementWord(data.movement),
    ]
  );
  const tier = column(
    board.end + 18,
    [{ text: style.label.toUpperCase(), color: style.accent }],
    [
      {
        text: data.level ? `LEVEL ${data.level}` : `${data.scoreV2}/1000`,
        color: WHITE,
      },
    ]
  );
  const w = tier.end + 18;
  const progress =
    data.levelProgress === null
      ? ""
      : bar(boardX, 56, w - boardX - 18, 3, data.levelProgress, style.accent);

  const where =
    data.board === "all"
      ? "globally"
      : data.board === "month"
        ? "this season"
        : "this week";
  const title = `DevTrack: #${data.rank} of ${data.total} ${where}, ${style.label} tier${data.level ? `, level ${data.level}` : ""}`;
  return wrap(
    w,
    H,
    title,
    frame(w, H, style.accent) +
      trophy +
      text(rank, ICON, NUMBER_TOP, 4, WHITE) +
      board.svg +
      tier.svg +
      progress +
      sheen(w, H)
  );
}
