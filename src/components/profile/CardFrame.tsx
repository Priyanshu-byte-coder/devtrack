"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import type { CardSize } from "@/lib/gamification/share-card";
import "./studio.css";

/** A share card on the page: drawn at its real size, then scaled to fit. */
export default function CardFrame({
  width,
  height,
  label,
  children,
}: CardSize & { label: string; children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);

  useLayoutEffect(() => {
    const box = frame.current!;
    const fit = () => setScale(box.clientWidth / width);
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    return () => observer.disconnect();
  }, [width]);

  return (
    <div
      ref={frame}
      role="img"
      aria-label={label}
      className="cs-frame"
      style={{ "--ratio": width / height } as CSSProperties}
    >
      <div
        aria-hidden="true"
        style={{ width, height, transform: `scale(${scale})` }}
      >
        {children}
      </div>
    </div>
  );
}
