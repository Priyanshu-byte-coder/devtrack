"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  useTransition,
  type ReactNode,
} from "react";
import Link from "@/components/Link";
import {
  cleanQuery,
  playersHref,
  type PlayerFilters,
} from "@/lib/admin/filters";

const SEARCH_DELAY_MS = 300;

interface FilterState {
  /** What was asked for last, which the rows may not show yet. */
  wanted: PlayerFilters;
  pending: boolean;
  /** Changes some filters, keeps the rest, and goes to page 1. */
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

/**
 * The filters of the Players page. They live in the URL and the server sends
 * the rows. Until those arrive, a second change builds on the first one and
 * not on the address, which still has the old filters.
 */
export default function PlayerFilterState({
  filters,
  children,
}: {
  filters: PlayerFilters;
  children: ReactNode;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [wanted, setWanted] = useState(filters);
  const [query, setQuery] = useState(filters.q ?? "");
  // For the search timer, which runs later than the render that started it.
  const latest = useRef(filters);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => {
    if (pending || playersHref(filters) === playersHref(latest.current)) return;
    // Back, a quick view or the pager: the address wins over what was typed.
    clearTimeout(timer.current);
    latest.current = filters;
    setWanted(filters);
    setQuery(filters.q ?? "");
  }, [filters, pending]);

  useEffect(() => () => clearTimeout(timer.current), []);

  const navigate = (change: Partial<PlayerFilters>, replace = false) => {
    const next = { ...latest.current, ...change, page: 1 };
    latest.current = next;
    setWanted(next);
    const href = playersHref(next);
    startTransition(() =>
      replace
        ? router.replace(href, { scroll: false })
        : router.push(href, { scroll: false })
    );
  };

  const searchFor = (text: string) => {
    clearTimeout(timer.current);
    const q = cleanQuery(text);
    if (q !== latest.current.q) navigate({ q }, true);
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
          navigate(change);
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
      href={playersHref({ ...wanted, ...change, page: 1 })}
      onNavigate={(event) => {
        event.preventDefault();
        go(change);
      }}
    />
  );
}
