import type { Tier } from "@/lib/gamification/scoring";

/**
 * Tier colours. Fixed rather than theme tokens: a tier should look the same
 * everywhere it appears, on any theme, like a medal.
 *
 * - `fill` with `text`: the badge chip; text clears WCAG AA on the fill.
 * - `gem`: the gem's highlight pixels.
 * - `accent`: the tier colour for text, bars and pictures on near-black (README
 *   badges, share cards); clears AAA (7:1) on #020204. The same values as
 *   `data-tier` in components/nd/kit.css.
 */
export const TIER_STYLE: Record<
  Tier,
  { label: string; fill: string; text: string; gem: string; accent: string }
> = {
  bronze: {
    label: "Bronze",
    fill: "#8f5426",
    text: "#fff6ec",
    gem: "#ffd2a8",
    accent: "#d9955c",
  },
  silver: {
    label: "Silver",
    fill: "#a9b9d6",
    text: "#0b1020",
    gem: "#ffffff",
    accent: "#a9b9d6",
  },
  gold: {
    label: "Gold",
    fill: "#ffbe2e",
    text: "#2a1d00",
    gem: "#fff4c2",
    accent: "#ffbe2e",
  },
  platinum: {
    label: "Platinum",
    fill: "#2fe0cd",
    text: "#032b28",
    gem: "#d6fffb",
    accent: "#2fe0cd",
  },
  diamond: {
    label: "Diamond",
    fill: "#7a9dff",
    text: "#061336",
    gem: "#e3ebff",
    accent: "#7a9dff",
  },
  legend: {
    label: "Legend",
    fill: "#9b30e0",
    text: "#ffffff",
    gem: "#ffe1f7",
    accent: "#c582ff",
  },
};
