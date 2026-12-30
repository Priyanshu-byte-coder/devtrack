"use client";

import { useState, type ReactNode } from "react";
import css from "@/components/leaderboard/board.module.css";

/**
 * A long board opens on its first rows. The rest are in the page already
 * (for crawlers and for "find your row"), hidden by `moreRowClass` until
 * "Show more" is pressed.
 */
export default function RowsToggle({
  hidden,
  noun,
  board,
  children,
}: {
  /** How many rows are hidden while collapsed. */
  hidden: number;
  /** What a row is, plural: "players", "colleges". */
  noun: string;
  /** Which board this is: another one starts folded again. */
  board: string;
  children: ReactNode;
}) {
  const [expanded, setExpanded] = useState(false);
  const [last, setLast] = useState(board);
  if (board !== last) {
    // Not a key on the component: the rows have to stay to slide.
    setLast(board);
    setExpanded(false);
  }
  return (
    <div data-expanded={expanded} className="group/rows">
      {children}
      {hidden > 0 && (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className={`nd-line ${css.toggle}`}
        >
          {expanded ? "Show fewer" : `Show ${hidden} more ${noun}`}
        </button>
      )}
    </div>
  );
}
