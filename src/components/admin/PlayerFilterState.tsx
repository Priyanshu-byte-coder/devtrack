"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import Link from "@/components/Link";
import {
  changeFilters,
  cleanQuery,
  playersHref,
  type PlayerFilters,
} from "@/lib/admin/filters";
import { useFilters } from "./use-filters";

const SEARCH_DELAY_MS = 300;

interface FilterState {
  /** What was asked for last, which the rows may not show yet. */
  wanted: PlayerFilters;
  pending: boolean;
  /** Changes some filters, keeps the rest, and goes to page 1 if the rows change. */
  go: (change: Partial<PlayerFilters>) => void;
  /** The text in the search box. */
  query: string;
  type: (text: string) => void;
  search: () => void;
}

const Context = createContext<FilterState | null>(null);

export function usePlayerFilters(): FilterState {
  const state = useContext(Context);
  if (!state) throw new Error("PlayerFilterState is missing");
  return state;
}

/** Another column doesn't move the rows, so it keeps the page. */
const merge = (filters: PlayerFilters, change: Partial<PlayerFilters>) => {
  const next = changeFilters(filters, change);
  return "columns" in change ? { ...next, page: filters.page } : next;
};

/** The one filter state of the Players page, shared by all its controls. */
export default function PlayerFilterState({
  filters,
  children,
}: {
  filters: PlayerFilters;
  children: ReactNode;
}) {
  const [query, setQuery] = useState(filters.q ?? "");
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const { wanted, pending, latest, go } = useFilters(filters, {
    hrefFor: playersHref,
    merge,
    onLeave: useCallback(({ q }: PlayerFilters) => {
      clearTimeout(timer.current);
      setQuery(q ?? "");
    }, []),
  });

  useEffect(() => () => clearTimeout(timer.current), []);

  const searchFor = (text: string) => {
    clearTimeout(timer.current);
    const q = cleanQuery(text);
    if (q !== latest.current.q) go({ q }, true);
  };

  return (
    <Context.Provider
      value={{
        wanted,
        pending,
        go: (change) => {
          // Removing the username also empties the box.
          if ("q" in change) {
            clearTimeout(timer.current);
            setQuery(change.q ?? "");
          }
          go(change);
        },
        query,
        type: (text) => {
          setQuery(text);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => searchFor(text), SEARCH_DELAY_MS);
        },
        search: () => searchFor(query),
      }}
    >
      {children}
    </Context.Provider>
  );
}

/** A link that changes some filters and keeps the rest. */
export function FilterLink({
  change,
  ...props
}: {
  change: Partial<PlayerFilters>;
  "aria-label"?: string;
  "data-on"?: boolean;
  children: ReactNode;
}) {
  const { wanted, go } = usePlayerFilters();
  return (
    <Link
      {...props}
      href={playersHref(merge(wanted, change))}
      onNavigate={(event) => {
        event.preventDefault();
        go(change);
      }}
    />
  );
}
