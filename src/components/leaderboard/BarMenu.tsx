"use client";

import { useEffect, useId, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";
import Link from "@/components/Link";
import css from "@/components/leaderboard/board.module.css";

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

  return (
    <div ref={root} className="relative">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen((value) => !value)}
        className={css.control}
      >
        <span>{caption}</span>
        <span>{current}</span>
        <ChevronDown
          aria-hidden="true"
          width={15}
          height={15}
          style={{ transform: open ? "rotate(180deg)" : undefined }}
        />
      </button>
      <div
        id={listId}
        role="group"
        aria-label={groupLabel}
        hidden={!open}
        className={css.menu}
      >
        {items.map((item) =>
          "href" in item ? (
            <Link
              key={item.key}
              href={item.href}
              scroll={false}
              aria-current={item.active ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              <span>{item.label}</span>
              {item.hint && <span>{item.hint}</span>}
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
            >
              <span>{item.label}</span>
              {item.hint && <span>{item.hint}</span>}
            </button>
          )
        )}
      </div>
    </div>
  );
}
