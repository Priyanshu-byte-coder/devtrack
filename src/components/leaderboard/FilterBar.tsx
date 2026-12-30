"use client";

import { useId, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";

/**
 * The board's filters. On a phone they fold into a drawer behind a one-line
 * summary ("Overall · All time · All languages"), so the board starts near
 * the top of the screen; on wider screens every choice is in view.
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
    <div>
      <div className="lb-summary">
        <p>{summary.join(" · ")}</p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className="nd-line nd-chip"
        >
          <SlidersHorizontal aria-hidden="true" size={18} />
          Filters
        </button>
      </div>
      <div id={panelId} className="lb-filters" data-open={open}>
        {children}
      </div>
    </div>
  );
}
