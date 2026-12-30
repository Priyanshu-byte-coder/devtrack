"use client";

import { useEffect, useRef } from "react";

const fmt = new Intl.NumberFormat("en-US");
const number = (text: string) => Number(text.replace(/[^\d.-]/g, "")) || 0;

/**
 * A number that counts up to its value, and on to the next one when it changes.
 * The server's HTML and screen readers have the value itself.
 */
export default function Counter({
  value,
  run,
  calm,
}: {
  /** As it is written: "15,200". */
  value: string;
  /** Whether it can be seen yet. */
  run: boolean;
  /** No counting, just the number. */
  calm: boolean;
}) {
  const el = useRef<HTMLElement>(null);
  const from = useRef(0);

  useEffect(() => {
    const target = number(value);
    if (!run) {
      from.current = 0;
      return;
    }
    const start = from.current;
    from.current = target;
    if (
      calm ||
      start === target ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    ) {
      el.current!.textContent = value;
      return;
    }
    let frame = 0;
    const began = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, Math.max(0, now - began) / 1000);
      const eased = 1 - (1 - t) ** 4;
      el.current!.textContent =
        t < 1
          ? fmt.format(Math.round(start + (target - start) * eased))
          : value;
      if (t < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [value, run, calm]);

  return (
    <>
      <span className="sr-only">{value}</span>
      <b ref={el} aria-hidden="true">
        {value}
      </b>
    </>
  );
}
