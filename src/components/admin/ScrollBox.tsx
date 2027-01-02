"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A table that scrolls by itself. Next.js only scrolls the window on a page
 * change, so this goes back to the first row when `top` changes. Not a `key`:
 * that would take the focus away from a sort link that was just used.
 */
export default function ScrollBox({
  top,
  children,
}: {
  top?: string;
  children: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (box.current) box.current.scrollTop = 0;
  }, [top]);
  return (
    <div ref={box} className="adm-scroll">
      {children}
    </div>
  );
}
