"use client";

import { useLayoutEffect, useRef } from "react";

/** Space kept between a popover and the screen edge. */
export const VIEWPORT_GAP_PX = 8;

/**
 * How far to slide a box sideways so it sits inside the viewport with a
 * small gap. Boxes wider than the screen get pinned to the left gap (the
 * caller also caps their width).
 */
export function viewportShift(
  left: number,
  right: number,
  viewportWidth: number,
  gap = VIEWPORT_GAP_PX
): number {
  if (left < gap) return gap - left;
  if (right > viewportWidth - gap) {
    return Math.max(gap - left, viewportWidth - gap - right);
  }
  return 0;
}

/**
 * For dropdowns positioned with `absolute right-0` (or left-0) under their
 * button: on a phone the button often sits on the other side of the screen,
 * and the menu hangs off the edge. Attach the returned ref to the popover; while
 * `open`, it is nudged sideways (and its width capped) to stay on screen.
 */
export function useKeepInViewport<T extends HTMLElement>(open: boolean) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const place = () => {
      el.style.translate = "";
      el.style.maxWidth = `calc(100vw - ${2 * VIEWPORT_GAP_PX}px)`;
      const box = el.getBoundingClientRect();
      const dx = viewportShift(box.left, box.right, window.innerWidth);
      if (dx) el.style.translate = `${dx}px 0`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [open]);
  return ref;
}
