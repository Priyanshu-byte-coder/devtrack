import type { Side } from "@/lib/duel";

/**
 * The names typed into the duel form, for the two towers behind it (they live
 * outside React and read this every frame).
 */
export const corners: Record<Side, string> = { left: "", right: "" };
