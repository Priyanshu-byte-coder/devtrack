"use client";

import { useEffect } from "react";
import type Lenis from "lenis";

/**
 * Eases mouse-wheel scrolling, which otherwise jumps about 100px a notch and
 * drags the 3D scenes along in steps. Same browsers as the 3D stage. Touch,
 * keyboard, links and everything else keep the browser's own scrolling.
 */
export default function SmoothScroll() {
  useEffect(() => {
    if (
      !document.documentElement.classList.contains("stage-on") ||
      matchMedia("(prefers-reduced-motion: reduce)").matches ||
      !matchMedia("(any-pointer: fine)").matches
    )
      return;
    let cancelled = false;
    let lenis: Lenis | undefined;
    void import("lenis")
      .then(({ default: Smooth }) => {
        if (cancelled) return;
        lenis = new Smooth({
          autoRaf: true,
          // Menus, dialogs and tables scroll themselves first.
          allowNestedScroll: true,
          // A page change must not keep gliding on the next page.
          stopInertiaOnNavigate: true,
          // Open dialogs lock the page with this.
          virtualScroll: () => document.body.style.overflow !== "hidden",
        });
      })
      .catch(() => {
        // The chunk didn't load: the browser's own scrolling.
      });
    return () => {
      cancelled = true;
      lenis?.destroy();
    };
  }, []);
  return null;
}
