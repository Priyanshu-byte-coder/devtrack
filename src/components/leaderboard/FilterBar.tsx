"use client";

import { useId, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * The board's filters in one bar. On a phone they fold into a drawer behind
 * a one-line summary ("Overall · All time · All languages"), so the board
 * starts near the top of the screen; from `sm` up they sit in a row.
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
    <div className="border-t-4 border-dotted border-[var(--border)]">
      <div className="flex items-center justify-between gap-3 px-3 py-2.5 sm:hidden">
        <p className="min-w-0 text-sm text-[var(--muted-foreground)]">
          {summary.join(" · ")}
        </p>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            "px-frame inline-flex shrink-0 items-center gap-2 px-2.5 py-1.5 font-pixel text-[10px] uppercase tracking-[0.12em] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]",
            open
              ? "bg-[var(--control)] text-[var(--accent)] [--px-c:var(--accent)]"
              : "bg-[var(--control)] text-[var(--card-foreground)]"
          )}
        >
          <SlidersHorizontal aria-hidden="true" className="h-3.5 w-3.5" />
          Filters
        </button>
      </div>
      <div
        id={panelId}
        className={cn(
          "flex-col items-stretch gap-2 px-3 pb-3 sm:flex sm:flex-row sm:flex-wrap sm:items-center sm:py-3",
          open ? "flex" : "hidden"
        )}
      >
        {children}
      </div>
    </div>
  );
}
