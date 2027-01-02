"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/**
 * Filters that live in the URL, while the server sends what they show. Until
 * that arrives, a second change builds on the first one and not on the
 * address, which still has the old filters.
 */
export function useFilters<T extends object>(
  filters: T,
  {
    hrefFor,
    merge,
    onLeave,
  }: {
    hrefFor: (filters: T) => string;
    merge: (filters: T, change: Partial<T>) => T;
    /**
     * The address changed by itself: back, a quick view or the pager. Keep it
     * the same function: the effect may only run for new filters, or it would
     * undo a change that isn't marked as pending yet.
     */
    onLeave?: (filters: T) => void;
  }
) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [wanted, setWanted] = useState(filters);
  // For a search timer, which runs later than the render that started it.
  const latest = useRef(filters);

  useEffect(() => {
    if (pending || hrefFor(filters) === hrefFor(latest.current)) return;
    latest.current = filters;
    setWanted(filters);
    onLeave?.(filters);
  }, [filters, pending, hrefFor, onLeave]);

  return {
    /** What was asked for last, which the page may not show yet. */
    wanted,
    pending,
    latest,
    /** Changes some filters and keeps the rest. */
    go(change: Partial<T>, replace = false) {
      const next = merge(latest.current, change);
      latest.current = next;
      setWanted(next);
      startTransition(() =>
        router[replace ? "replace" : "push"](hrefFor(next), { scroll: false })
      );
    },
  };
}
