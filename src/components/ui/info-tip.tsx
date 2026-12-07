"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

type Tone = "card" | "cabinet";

const BUTTON_TONE: Record<Tone, string> = {
  card: "border-[var(--border)] bg-[var(--card)] text-[var(--muted-foreground)] hover:border-[var(--accent)] hover:text-[var(--accent)] aria-expanded:border-[var(--accent)] aria-expanded:text-[var(--accent)] focus-visible:ring-[var(--focus-ring)]",
  // Year in Code is always dark; --level-c is the current level's colour.
  cabinet:
    "border-white/30 bg-transparent text-slate-300 hover:border-[var(--level-c)] hover:text-white aria-expanded:border-[var(--level-c)] aria-expanded:text-white focus-visible:ring-white/40",
};

const PANEL_TONE: Record<Tone, string> = {
  // The accent frame matches the lit (i); the hard shadow follows the
  // frame's notched corners.
  card: "px-frame px-frame-accent bg-[var(--card)] text-[var(--card-foreground)] [filter:drop-shadow(4px_4px_0_rgba(0,0,0,0.16))]",
  cabinet:
    "border-2 border-[var(--level-c)] bg-[#0b1024] text-slate-100 shadow-[6px_6px_0_rgba(0,0,0,0.45)]",
};

/** A pixel "i", drawn rather than typed so it stays crisp in the pixel font's place. */
function PixelI() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 3 7"
      width="6"
      height="14"
      shapeRendering="crispEdges"
      fill="currentColor"
    >
      <rect x="1" y="0" width="1" height="1" />
      <rect x="0" y="2" width="2" height="1" />
      <rect x="1" y="3" width="1" height="3" />
      <rect x="0" y="6" width="3" height="1" />
    </svg>
  );
}

/**
 * A small (i) that explains a number. Hover shows it with a mouse; a click,
 * tap or Enter keeps it open until Escape, a second click or a tap outside.
 *
 * The panel is positioned against the nearest positioned ancestor, so the
 * caller decides where it lines up: give the row it explains `relative`.
 * Its content must be phrasing content (spans), as it can sit inside a <p>.
 */
export function InfoTip({
  label,
  children,
  tone = "card",
  side = "bottom",
  className,
}: {
  /** Accessible name of the button, e.g. "How languages are counted". */
  label: string;
  children: ReactNode;
  tone?: Tone;
  side?: "top" | "bottom";
  className?: string;
}) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  // Leaving the button for the panel crosses a gap; a short grace period
  // keeps the panel open on the way.
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setOpen(false);
      setPinned(false);
    };
    const onPointerDown = (event: PointerEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) close();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      buttonRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <span
      ref={rootRef}
      className={cn("inline-flex align-middle", className)}
      onPointerEnter={(event) => {
        clearTimeout(closeTimer.current);
        if (event.pointerType === "mouse") setOpen(true);
      }}
      onPointerLeave={(event) => {
        if (event.pointerType !== "mouse" || pinned) return;
        closeTimer.current = setTimeout(() => setOpen(false), 150);
      }}
      onBlur={(event) => {
        if (!rootRef.current?.contains(event.relatedTarget as Node | null)) {
          setOpen(false);
          setPinned(false);
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => {
          const next = !pinned;
          setPinned(next);
          setOpen(next);
        }}
        className={cn(
          "inline-flex h-[18px] w-[18px] shrink-0 cursor-help items-center justify-center border-2 transition-colors focus-visible:outline-none focus-visible:ring-2",
          BUTTON_TONE[tone]
        )}
      >
        <PixelI />
      </button>
      {/* The padding bridges the gap to the button, so moving the mouse onto
          the panel doesn't close it. */}
      <span
        id={panelId}
        // No `relative` here: the panel lines up with the caller's positioned row.
        className={cn(
          "absolute left-0 z-30 block w-[21rem] max-w-full transition-[opacity,transform] duration-150 motion-reduce:transition-none",
          side === "bottom" ? "top-full pt-2" : "bottom-full pb-2",
          open
            ? "visible translate-y-0 opacity-100"
            : cn(
                "pointer-events-none invisible opacity-0",
                side === "bottom" ? "-translate-y-1" : "translate-y-1"
              )
        )}
      >
        <span className={cn("block p-4 text-left", PANEL_TONE[tone])}>
          {children}
        </span>
      </span>
    </span>
  );
}
