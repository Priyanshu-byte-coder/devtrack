"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useKeepInViewport } from "@/hooks/useKeepInViewport";

export function MetricHelp({
  label,
  children,
}: {
  label: string;
  children: string;
}) {
  const tooltipId = useId();
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [mode, setMode] = useState<"hover" | "focus" | "pinned" | null>(null);
  const open = mode !== null;
  const tooltipRef = useKeepInViewport<HTMLSpanElement>(open);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setMode(null);
    }
    function onPointerDown(event: PointerEvent) {
      if (!triggerRef.current?.contains(event.target as Node)) setMode(null);
    }
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [open]);

  return (
    <span
      ref={triggerRef}
      className="relative inline-flex shrink-0 align-middle"
      onPointerEnter={(event) => {
        if (event.pointerType === "mouse") {
          setMode((current) => current ?? "hover");
        }
      }}
      onPointerLeave={() =>
        setMode((current) => (current === "hover" ? null : current))
      }
    >
      <button
        type="button"
        aria-label={label}
        aria-describedby={tooltipId}
        onFocus={() => setMode("focus")}
        onBlur={() => setMode(null)}
        onClick={() =>
          setMode((current) => (current === "pinned" ? null : "pinned"))
        }
        className="inline-flex size-6 items-center justify-center border border-[var(--border)] bg-[var(--card-muted)] text-[10px] font-bold text-[var(--muted-foreground)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
      >
        ?
      </button>
      <span
        ref={tooltipRef}
        id={tooltipId}
        role="tooltip"
        hidden={!open}
        className="absolute bottom-full right-0 z-30 w-52 bg-[var(--foreground)] px-3 py-2 text-left font-sans text-xs font-medium leading-relaxed text-[var(--background)] normal-case tracking-normal"
      >
        {children}
      </span>
    </span>
  );
}
