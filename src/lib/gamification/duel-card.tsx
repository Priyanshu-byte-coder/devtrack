/**
 * The share card for a duel: two towers, two faces, one winner.
 * Built from the parts in share-card.tsx and rendered by next/og (Satori).
 */

import type { DuelFighter, DuelResult } from "@/lib/duel";
import { TIER_STYLE } from "./tier-palette";
import {
  Art,
  Avatar,
  Big,
  CYAN,
  Card,
  Line,
  MUTED,
  Name,
  ORANGE,
  SHARE_CARD_SIZE,
  WHITE,
  barHeight,
  fitSize,
  minText,
  type CardSize,
} from "./share-card";

const GOLD = TIER_STYLE.gold.accent;

function Side({
  fighter,
  color,
  wins,
  width,
  face,
  min,
}: {
  fighter: DuelFighter;
  color: string;
  wins: number;
  width: number;
  /** Size of the picture; the words follow it. */
  face: number;
  min: number;
}) {
  const tier = fighter.tier && {
    text: TIER_STYLE[fighter.tier].label.toUpperCase(),
    color: TIER_STYLE[fighter.tier].accent,
    scale: 1,
  };
  const names = Math.round(face * 0.34);
  const level = { text: `LEVEL ${fighter.level}`, color: MUTED, scale: 1 };
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: Math.round(face * 0.12),
        width,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: face * 0.16 }}>
        <Avatar login={fighter.login} size={face} frame={color} />
        <Big size={Math.round(face * 1.5)} color={color}>
          {String(wins)}
        </Big>
      </div>
      {/* The same height for both, so their tiers line up. */}
      <div style={{ display: "flex", alignItems: "center", height: names }}>
        <Name
          login={fighter.login}
          width={width}
          height={names}
          max={Math.round(face * 0.48)}
          center
        />
      </div>
      <Line
        width={width}
        max={Math.round(face * 0.4)}
        min={min}
        choices={tier ? [[tier, { ...level, gap: 0.35 }], [tier]] : [[level]]}
      />
    </div>
  );
}

export function DuelCard({
  left,
  right,
  result,
  art,
  ...size
}: Partial<CardSize> & {
  left: DuelFighter;
  right: DuelFighter;
  result: DuelResult;
  /** Where the "tower-cyan" and "tower-orange" pictures are. */
  art?: { left: string; right: string };
}) {
  const card = { ...SHARE_CARD_SIZE, ...size };
  const room = card.height - barHeight(card);
  const winner = result.winner && (result.winner === "left" ? left : right);
  const color = !winner ? GOLD : winner === left ? CYAN : ORANGE;
  const headline = winner ? `@${winner.login}` : "IT'S A DRAW";
  const face = Math.round(Math.min(card.width * 0.15, room * 0.3));
  const tower = Math.round(Math.min(room * 1.05, card.width * 0.6));
  // Only a slope of each tower shows, so the words have the middle.
  const off = -Math.round(tower * 0.76);
  const inner = card.width - 96;
  // The towers' blocks start a little inside their pictures.
  const middle = card.width - 2 * Math.round(tower * 0.345);
  const between = Math.round(card.width * 0.04);
  const side = {
    width: Math.floor((middle - between) / 2),
    face,
    min: minText(card),
  };
  return (
    <Card
      {...card}
      accent={color}
      ask={winner ? "CAN YOU BEAT THEM?" : "CAN YOU BEAT BOTH?"}
      art={
        art && (
          <div
            style={{
              display: "flex",
              position: "absolute",
              top: 0,
              left: 0,
              width: card.width,
              height: room,
            }}
          >
            <Art
              src={art.left}
              height={tower}
              style={{ left: off, bottom: 0 }}
            />
            <Art
              src={art.right}
              height={tower}
              style={{ right: off, bottom: 0 }}
            />
          </div>
        )
      }
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "space-between",
          width: card.width,
          height: room,
          padding: `${Math.round(room * 0.08)}px 48px ${Math.round(room * 0.06)}px`,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: Math.round(room * 0.04),
          }}
        >
          <Big
            size={fitSize(headline, inner, Math.round(room * 0.27))}
            color={color}
          >
            {headline}
          </Big>
          {winner && (
            <Big
              size={Math.round(room * 0.15)}
              color={result.flawless ? GOLD : WHITE}
            >
              {result.flawless ? "FLAWLESS VICTORY" : "WINS THE DUEL"}
            </Big>
          )}
        </div>
        <div
          style={{ display: "flex", alignItems: "flex-start", gap: between }}
        >
          <Side fighter={left} color={CYAN} wins={result.wins.left} {...side} />
          <Side
            fighter={right}
            color={ORANGE}
            wins={result.wins.right}
            {...side}
          />
        </div>
      </div>
    </Card>
  );
}
