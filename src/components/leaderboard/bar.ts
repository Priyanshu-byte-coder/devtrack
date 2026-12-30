/**
 * Shared class names for the leaderboard's long lists. Kept out of the client
 * components so server components can import them as plain strings.
 */

/** On a row past the first screenful: hidden until the list is expanded. */
export const moreRowClass = "group-data-[expanded=false]/rows:hidden";

/** On a marker shown only while the list is collapsed. */
export const collapsedOnlyClass = "group-data-[expanded=true]/rows:hidden";

/** Rows a long board shows before "Show more". */
export const COLLAPSED_ROWS = 25;
