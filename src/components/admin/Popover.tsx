"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** A button with a panel under it. Escape or a click elsewhere closes it. */
export default function Popover({
  label,
  className = "",
  children,
}: {
  label: ReactNode;
  className?: string;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const box = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const close = () => box.current?.removeAttribute("open");
    const onPointer = (event: PointerEvent) => {
      if (!box.current?.contains(event.target as Node)) close();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !box.current?.open) return;
      close();
      box.current.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointer);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onPointer);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  return (
    <details ref={box} className={`adm-pop ${className}`}>
      <summary className="adm-btn">{label}</summary>
      <div className="adm-pop__panel">
        {typeof children === "function"
          ? children(() => box.current?.removeAttribute("open"))
          : children}
      </div>
    </details>
  );
}
