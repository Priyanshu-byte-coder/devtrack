import type { CSSProperties } from "react";
import type { Tier } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import css from "./board.module.css";

/** The colour of a tier's lights; plain silver for a player without one. */
export const tierColor = (tier: Tier = "silver") => `var(--${tier})`;

/** A tier's light and its name. */
export default function TierLabel({ tier }: { tier: Tier }) {
  return (
    <span
      className={css.tier}
      style={{ "--c": tierColor(tier) } as CSSProperties}
    >
      {TIER_STYLE[tier].label}
    </span>
  );
}
