"use client";

import { useEffect, useRef } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PUBLIC_CACHE_PARAM } from "@/lib/public-page-cache";

const EVENT = "leaderboard-opening";

/** The board that is being opened: its path and query, or null. */
let opening: string | null = null;

/** A path and query without the proxy's cache marker (lib/public-page-cache). */
function address(href: string) {
  const url = new URL(href, window.location.href);
  url.searchParams.delete(PUBLIC_CACHE_PARAM);
  return url.pathname + url.search;
}

/**
 * For what opens another board without being a link, such as a filter. Opening
 * the board that is already there takes the mark away again.
 */
export function markOpening(href: string) {
  opening = address(href);
  window.dispatchEvent(new Event(EVENT));
}

/** The board being opened, or null: the next choice builds on it. */
export const openingBoard = () =>
  opening === null ? null : new URL(opening, window.location.href);

/**
 * A link on the open board was made for its filters. When one has just been
 * changed and is still loading, the link takes the change along, unless it sets
 * that filter itself.
 */
export function withPending(href: string) {
  const to = new URL(href, window.location.href);
  const next = openingBoard();
  if (next) {
    const here = new URLSearchParams(window.location.search);
    for (const name of ["lang", "period"]) {
      const value = next.searchParams.get(name);
      if (value === here.get(name)) continue;
      if (to.searchParams.get(name) !== here.get(name)) continue;
      if (value === null) to.searchParams.delete(name);
      else to.searchParams.set(name, value);
    }
  }
  return to.pathname + to.search;
}

/**
 * The open board stays until the next one is there. Meanwhile this marks the
 * page as busy, so that a filter or a tab answers at once.
 */
export default function BoardBusy() {
  const el = useRef<HTMLSpanElement>(null);
  const router = useRouter();
  const where = `${usePathname()}?${useSearchParams()}`;

  useEffect(() => {
    const page = el.current!.parentElement!;
    let timer = 0;
    const stop = () => {
      opening = null;
      window.clearTimeout(timer);
      page.removeAttribute("data-busy");
      page.removeAttribute("aria-busy");
    };
    const update = () => {
      if (opening === null || opening === address(window.location.href))
        return stop();
      page.setAttribute("data-busy", "");
      page.setAttribute("aria-busy", "true");
      // A board that never comes must not leave the page grey.
      window.clearTimeout(timer);
      timer = window.setTimeout(stop, 12000);
    };
    const click = (event: MouseEvent) => {
      const link = (event.target as Element).closest?.("a");
      if (
        !link ||
        event.defaultPrevented ||
        event.button !== 0 ||
        event.metaKey ||
        event.ctrlKey ||
        event.shiftKey ||
        event.altKey ||
        (link.target && link.target !== "_self")
      )
        return;
      const to = new URL(link.href, window.location.href);
      if (
        to.origin === window.location.origin &&
        to.pathname.startsWith("/leaderboard") &&
        !to.hash
      ) {
        const href = withPending(link.href);
        markOpening(href);
        if (href === to.pathname + to.search) return;
        event.preventDefault();
        router.push(href, { scroll: false });
      }
    };
    // A filter can be faster than this effect.
    if (opening !== null) update();
    // Before the links themselves, which cancel the click to navigate.
    page.addEventListener("click", click, true);
    window.addEventListener(EVENT, update);
    return () => {
      stop();
      page.removeEventListener("click", click, true);
      window.removeEventListener(EVENT, update);
    };
    // A new address is the next board, and it is there.
  }, [where, router]);

  return <span ref={el} hidden />;
}
