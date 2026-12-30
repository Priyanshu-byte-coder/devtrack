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
  type CardSize,
} from "./share-card";

const GOLD = TIER_STYLE.gold.accent;

function Side({
  fighter,
  color,
  wins,
  width,
  face,
}: {
  fighter: DuelFighter;
  color: string;
  wins: number;
  width: number;
  /** Size of the picture; the words follow it. */
  face: number;
}) {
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
        <Big size={Math.round(face * 1.35)} color={color}>
          {String(wins)}
        </Big>
      </div>
      <Name
        login={fighter.login}
        width={width - 24}
        max={Math.round(face * 0.42)}
        center
      />
      <Line
        width={width}
        max={Math.round(face * 0.28)}
        parts={[
          ...(fighter.tier
            ? [
                {
                  text: TIER_STYLE[fighter.tier].label.toUpperCase(),
                  color: TIER_STYLE[fighter.tier].accent,
                  scale: 1,
                },
              ]
            : []),
          {
            text: `LEVEL ${fighter.level}`,
            color: MUTED,
            scale: 1,
            gap: fighter.tier ? 0.35 : 0,
          },
        ]}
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
  const face = Math.round(Math.min(card.width * 0.14, room * 0.29));
  const tower = Math.round(Math.min(room * 1.05, card.width * 0.6));
  // Only a slope of each tower shows, so the words have the middle.
  const off = -Math.round(tower * 0.76);
  const inner = card.width - 96;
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
          padding: `${Math.round(room * 0.09)}px 48px ${Math.round(room * 0.07)}px`,
        }}
      >
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: Math.round(room * 0.05),
          }}
        >
          <Big
            size={fitSize(headline, inner, Math.round(room * 0.32))}
            color={color}
          >
            {headline}
          </Big>
          {winner && (
            <Big
              size={Math.round(room * 0.17)}
              color={result.flawless ? GOLD : WHITE}
            >
              {result.flawless ? "FLAWLESS VICTORY" : "WINS THE DUEL"}
            </Big>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "flex-start" }}>
          <Side
            fighter={left}
            color={CYAN}
            wins={result.wins.left}
            width={Math.round(inner * 0.34)}
            face={face}
          />
          <Side
            fighter={right}
            color={ORANGE}
            wins={result.wins.right}
            width={Math.round(inner * 0.34)}
            face={face}
          />
        </div>
      </div>
    </Card>
  );
}
