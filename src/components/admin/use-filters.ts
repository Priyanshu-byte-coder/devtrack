"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

/**
 * Filters kept in the URL. `shown` changes at once, before the server has
 * sent the new rows; `go` opens the URL for a change.
 */
export function useFilters<T extends object>(
  filters: T,
  hrefFor: (filters: T) => string
) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [shown, setShown] = useState(filters);

  // The page's own filters win when they change: back, a chip, a quick view.
  const here = hrefFor(filters);
  const [last, setLast] = useState(here);
  if (here !== last) {
    setLast(here);
    setShown(filters);
  }

  // Delayed and quick changes build on the newest filters.
  const current = useRef(shown);
  useEffect(() => {
    current.current = shown;
  }, [shown]);

  const go = (change: Partial<T>, { replace = false } = {}) => {
    const next = { ...current.current, ...change };
    current.current = next;
    setShown(next);
    const href = hrefFor(next);
    startTransition(() =>
      router[replace ? "replace" : "push"](href, { scroll: false })
    );
  };

  return { shown, pending, go, current };
}
