"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import Link from "@/components/Link";
import { cn } from "@/lib/utils";
import { barCaptionClass, barControlClass } from "@/components/leaderboard/bar";

export type BarMenuItem = {
  key: string;
  label: string;
  /** Small text after the label, e.g. how many places there are. */
  hint?: string;
  active: boolean;
} & ({ href: string } | { onSelect: () => void });

/**
 * One filter in the leaderboard's filter bar: a button showing the current
 * choice, opening a short list of the others. Items are links where the
 * choice is a page (crawlable, and they work before hydration), or buttons
 * where it's a client-side change.
 */
export default function BarMenu({
  caption,
  label,
  items,
  groupLabel,
}: {
  /** Shown before the value, e.g. "Rank by". */
  caption: string;
  /** Accessible name of the list, e.g. "Ranking". */
  groupLabel: string;
  items: BarMenuItem[];
  /** The current choice; defaults to the active item's label. */
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  const current = label ?? items.find((item) => item.active)?.label ?? "";

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const itemClass = (active: boolean) =>
    cn(
      "flex w-full items-baseline justify-between gap-4 px-3 py-2 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--focus-ring)]",
      active
        ? "bg-[var(--control)] text-[var(--accent-ink)] shadow-[inset_4px_0_0_0_var(--accent)]"
        : "text-[var(--card-foreground)] hover:bg-[var(--control-hover)]"
    );

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className={barControlClass}
      >
        <span className={barCaptionClass}>{caption}</span>
        <span>{current}</span>
        <ChevronDown
          aria-hidden="true"
          className={cn(
            "ml-auto h-3.5 w-3.5 shrink-0 text-[var(--muted-foreground)] transition-transform sm:ml-0",
            open && "rotate-180"
          )}
        />
      </button>
      <div
        id={listId}
        role="group"
        aria-label={groupLabel}
        hidden={!open}
        className="px-frame absolute left-0 right-0 top-full z-30 mt-2 min-w-[12rem] sm:right-auto bg-[var(--card)] py-1"
      >
        {items.map((item) =>
          "href" in item ? (
            <Link
              key={item.key}
              href={item.href}
              scroll={false}
              aria-current={item.active ? "page" : undefined}
              onClick={() => setOpen(false)}
              className={itemClass(item.active)}
            >
              <span>{item.label}</span>
              {item.hint && (
                <span className="font-pixel text-[10px] opacity-70">
                  {item.hint}
                </span>
              )}
            </Link>
          ) : (
            <button
              key={item.key}
              type="button"
              aria-pressed={item.active}
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
              className={itemClass(item.active)}
            >
              <span>{item.label}</span>
              {item.hint && (
                <span className="font-pixel text-[10px] opacity-70">
                  {item.hint}
                </span>
              )}
            </button>
          )
        )}
      </div>
    </div>
  );
}
