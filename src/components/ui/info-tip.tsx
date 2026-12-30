"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import "./info-tip.css";

/** A pixel "i", drawn rather than typed so it stays crisp in the pixel font's place. */
function PixelI() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 3 7"
      width="9"
      height="21"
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
 * The panel opens above the nearest positioned ancestor, so the caller
 * decides where it lines up: give the row it explains `relative`.
 * Its content must be phrasing content (spans), as it can sit inside a <p>.
 */
export function InfoTip({
  label,
  children,
}: {
  /** Accessible name of the button, e.g. "How languages are counted". */
  label: string;
  children: ReactNode;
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
      className="info-tip"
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
        className="info-tip__button"
      >
        <PixelI />
      </button>
      <span
        id={panelId}
        className={`info-tip__panel${open ? "" : " invisible"}`}
      >
        <span className="info-tip__plate">{children}</span>
      </span>
    </span>
  );
}
