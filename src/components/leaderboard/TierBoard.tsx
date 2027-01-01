"use client";

import { useEffect, type ReactNode } from "react";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type { Tier } from "@/lib/gamification/scoring";
import { RANKING_ID, clearTier, pickTier, useTierFocus } from "./tiers";

/**
 * The board. With a tier picked, CSS leaves only that tier's players
 * (`.lb-player[data-tier]`), so every row stays in the page for crawlers.
 */
export default function TierBoard({
  counts,
  top,
  children,
}: {
  /** Players listed here, per tier. */
  counts: Partial<Record<Tier, number>>;
  /** Set when only the first `top` players are listed. */
  top?: number;
  children: ReactNode;
}) {
  const { picked } = useTierFocus();
  useEffect(() => clearTier, []);
  const count = picked ? (counts[picked] ?? 0) : 0;

  return (
    <div id={RANKING_ID} className="lb-board" data-pick={picked ?? undefined}>
      <div role="status">
        {picked && (
          <div className="lb-picked" data-tier={picked}>
            <p className="nd-h2">{TIER_STYLE[picked].label}</p>
            <p>
              {count === 0
                ? "Nobody here yet"
                : `${count} ${count === 1 ? "player" : "players"}`}
              {top ? ` in the top ${top}` : ""}
            </p>
            <button
              type="button"
              className="nd-btn nd-btn-alt"
              onClick={() => pickTier(null)}
            >
              Show all tiers
            </button>
          </div>
        )}
      </div>
      {children}
    </div>
  );
}
