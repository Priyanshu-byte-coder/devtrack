/**
 * Shared class names for the leaderboard's filter bar and long lists. Kept
 * out of the client components so server components can import them as
 * plain strings.
 */

/** The look shared by the filter bar's menus and selects. */
export const barControlClass =
  "px-frame inline-flex min-h-9 w-[calc(100%-8px)] items-center gap-2 bg-[var(--control)] sm:w-auto px-2.5 py-1.5 text-left text-sm text-[var(--card-foreground)] transition-colors hover:bg-[var(--control-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]";

/** The small pixel caption inside a bar control: "Rank by", "Period". */
export const barCaptionClass =
  "font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]";

/** On a row past the first screenful: hidden until the list is expanded. */
export const moreRowClass = "group-data-[expanded=false]/rows:hidden";

/** On a marker shown only while the list is collapsed. */
export const collapsedOnlyClass = "group-data-[expanded=true]/rows:hidden";

/** Rows a long board shows before "Show more". */
export const COLLAPSED_ROWS = 25;
