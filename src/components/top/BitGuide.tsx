"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import { PrefetchKind } from "next/dist/client/components/router-reducer/router-reducer-types";
import { usePathname, useRouter } from "next/navigation";
import { early } from "@/components/nd/stage/early";
import { pageStageSettled } from "@/components/nd/stage/turn";
import type { Guide } from "./stage/guide";
import "./top.css";

const load = early(() => import("./stage/guide").then((m) => m.createGuide));

/**
 * Bit shows the way on the top developers pages (stage/guide.ts). Sits in
 * their shared layout, because he takes the visitor from one to the next.
 */
export default function BitGuide() {
  const router = useRouter();
  const pathname = usePathname();
  const guide = useRef<Guide | null>(null);

  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    // Decided by the root layout's head script, like every 3D scene.
    if (still || !document.documentElement.classList.contains("stage-on"))
      return;
    let cancelled = false;
    // Downloaded right away, but the page's own scene is built first.
    Promise.all([load(), pageStageSettled()])
      .then(([createGuide]) => {
        if (cancelled) return;
        guide.current = createGuide(Math.random, {
          open: (href) => router.push(href),
          // All of it: by default only the loading screen would be fetched,
          // which makes the list itself later.
          warm: (href) => router.prefetch(href, { kind: PrefetchKind.FULL }),
        });
        guide.current.arrived(location.pathname);
      })
      .catch(() => {}); // The links work without him.
    return () => {
      cancelled = true;
      guide.current?.dispose();
      guide.current = null;
    };
  }, [router]);

  // Before the new page is painted: its tiles make an entrance.
  useLayoutEffect(() => guide.current?.arrived(pathname ?? ""), [pathname]);

  return null;
}
