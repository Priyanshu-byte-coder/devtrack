import type { Side } from "@/lib/duel";

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The duel offered under a finished one. Its two fighters get a rematch;
 * anyone else takes on the winner, with their own name filled in when we
 * know it. `viewer` is null for guests, who all have to get the same page.
 */
export function nextDuel({
  left,
  right,
  winner,
  viewer,
}: {
  left: string;
  right: string;
  winner: Side | null;
  viewer: string | null;
}) {
  if (viewer && (same(viewer, left) || same(viewer, right))) {
    return {
      title: "Rematch",
      link: "Rematch",
      defaultLeft: viewer,
      defaultRight: "",
      submitLabel: "New duel",
    };
  }
  const best = winner === "left" ? left : winner === "right" ? right : null;
  return {
    title: !best
      ? "Your turn"
      : viewer
        ? `You vs @${best}`
        : `Think you can beat @${best}?`,
    link: "Your turn",
    defaultLeft: viewer ?? "",
    defaultRight: best ?? left,
    submitLabel: "Fight",
  };
}
