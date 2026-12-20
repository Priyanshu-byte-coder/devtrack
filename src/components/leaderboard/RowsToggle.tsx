"use client";

import { useState, type ReactNode } from "react";

/**
 * A long board opens on its first rows. The rest are in the page already
 * (for crawlers and for "find your row"), hidden by `moreRowClass` until
 * "Show more" is pressed.
 */
export default function RowsToggle({
  hidden,
  noun,
  children,
}: {
  /** How many rows are hidden while collapsed. */
  hidden: number;
  /** What a row is, plural: "players", "colleges". */
  noun: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  return (
    <div data-expanded={expanded} className="group/rows">
      {children}
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="block w-full border-t-2 border-dashed border-[var(--border)] px-4 py-3 text-center font-pixel text-xs uppercase tracking-[0.12em] text-[var(--accent)] transition-colors hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]"
        >
          {expanded ? "Show fewer" : `Show ${hidden} more ${noun}`}
        </button>
      )}
    </div>
  );
}
