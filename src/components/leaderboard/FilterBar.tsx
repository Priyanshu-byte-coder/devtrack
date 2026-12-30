"use client";

import { useId, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import css from "@/components/leaderboard/board.module.css";

/**
 * The board's filters in one bar. On a phone they fold into a drawer behind
 * a one-line summary ("Overall, All time, All languages"), so the board
 * starts higher up; on wider pages they sit in a row.
 */
export default function FilterBar({
  summary,
  children,
}: {
  /** What the filters are set to, in a few words each. */
  summary: string[];
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className={css.filters}>
      <div className={css.filterSummary}>
        <p>{summary.join(", ")}</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className={css.control}
        >
          <SlidersHorizontal aria-hidden="true" width={15} height={15} />
          <span>Filters</span>
        </button>
      </div>
      <div
        id={panelId}
        className={css.filterRow}
        data-open={open ? "" : undefined}
      >
        {children}
      </div>
    </div>
  );
}
