"use client";

import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import { TIERS, TIER_THRESHOLDS } from "@/lib/gamification/scoring";
import { lightTier, pickTier, useTierFocus } from "./tiers";

const TOP_DOWN = [...TIERS].reverse();

/**
 * The pyramid's steps as buttons: each lights its step and shows only that
 * tier on the board.
 */
export default function TierSteps() {
  const { lit, picked } = useTierFocus();
  return (
    <div role="group" aria-label="Show one tier" className="lb-steps">
      {TOP_DOWN.map((tier) => (
        <button
          key={tier}
          type="button"
          data-tier={tier}
          data-lit={lit === tier || undefined}
          aria-pressed={picked === tier}
          onClick={() => pickTier(tier)}
          onPointerEnter={() => lightTier(tier)}
          onPointerLeave={() => lightTier(null)}
          onFocus={() => lightTier(tier)}
          onBlur={() => lightTier(null)}
        >
          {TIER_STYLE[tier].label}{" "}
          <span>
            {TIER_THRESHOLDS[tier]}+<span className="sr-only"> points</span>
          </span>
        </button>
      ))}
    </div>
  );
}
