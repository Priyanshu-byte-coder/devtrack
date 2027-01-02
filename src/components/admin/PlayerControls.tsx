"use client";

import { Search, SlidersHorizontal } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { playersHref, type PlayerFilters } from "@/lib/admin/filters";
import { STATUSES, STATUS_LABEL, type PlayerStatus } from "@/lib/admin/types";

const SEARCH_DELAY_MS = 300;

const RANGES = [
  { label: "Score", min: "score_min", max: "score_max" },
  { label: "Commits", min: "commits_min", max: "commits_max" },
  { label: "Streak (days)", min: "streak_min", max: "streak_max" },
] as const;
const RANGE_KEYS = RANGES.flatMap(({ min, max }) => [min, max]);

/**
 * The filters that need typing or picking. Every change goes to the URL and
 * the server sends the new rows.
 */
export default function PlayerControls({
  filters,
  countries,
}: {
  filters: PlayerFilters;
  countries: { code: string; name: string }[];
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState(filters.q ?? "");
  const search = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Back, a quick view or "Clear all" changed the search from outside.
  const [lastQuery, setLastQuery] = useState(filters.q);
  if (filters.q !== lastQuery) {
    setLastQuery(filters.q);
    if ((filters.q ?? "") !== query.trim()) setQuery(filters.q ?? "");
  }

  // Delayed searches read the filters of the moment they run.
  const current = useRef(filters);
  useEffect(() => {
    current.current = filters;
  }, [filters]);

  useEffect(() => {
    const focusSearch = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target.closest("input, select, textarea, dialog")
      )
        return;
      event.preventDefault();
      search.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => {
      document.removeEventListener("keydown", focusSearch);
      clearTimeout(timer.current);
    };
  }, []);

  const go = (change: Partial<PlayerFilters>, replace = false) => {
    const href = playersHref({ ...current.current, ...change, page: 1 });
    startTransition(() =>
      replace
        ? router.replace(href, { scroll: false })
        : router.push(href, { scroll: false })
    );
  };

  const searchFor = (text: string) => {
    clearTimeout(timer.current);
    const q = text.trim() || undefined;
    if (q !== current.current.q) go({ q }, true);
  };

  const applyRanges = (form: FormData) => {
    const text = (key: string) => String(form.get(key) ?? "") || undefined;
    const number = (key: string) => {
      const value = text(key);
      return value === undefined ? undefined : Number(value);
    };
    go({
      ...Object.fromEntries(RANGE_KEYS.map((key) => [key, number(key)])),
      joined_from: text("joined_from"),
      joined_to: text("joined_to"),
      // Two ways to say the same thing: the dates win.
      new: text("joined_from") ? undefined : current.current.new,
    });
  };

  const ranges = [
    ...RANGE_KEYS,
    "joined_from" as const,
    "joined_to" as const,
  ].map((key) => filters[key]);
  const active = ranges.filter((value) => value !== undefined).length;

  return (
    <div className="adm-controls" aria-busy={pending}>
      <form
        role="search"
        className="adm-search"
        onSubmit={(event) => {
          event.preventDefault();
          searchFor(query);
        }}
      >
        <Search aria-hidden="true" />
        <input
          ref={search}
          type="search"
          value={query}
          maxLength={39}
          aria-label="Search by GitHub username"
          aria-keyshortcuts="/"
          placeholder="Search username"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            const text = event.target.value;
            setQuery(text);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => searchFor(text), SEARCH_DELAY_MS);
          }}
        />
        <kbd aria-hidden="true">/</kbd>
      </form>

      <select
        className="adm-input"
        aria-label="Board status"
        value={filters.status ?? ""}
        onChange={(event) =>
          go({ status: (event.target.value as PlayerStatus) || undefined })
        }
      >
        <option value="">Any status</option>
        {STATUSES.map((status) => (
          <option key={status} value={status}>
            {STATUS_LABEL[status]}
          </option>
        ))}
      </select>

      <select
        className="adm-input"
        aria-label="Country"
        value={filters.country ?? ""}
        onChange={(event) => go({ country: event.target.value || undefined })}
      >
        <option value="">Any country</option>
        {countries.map(({ code, name }) => (
          <option key={code} value={code}>
            {name}
          </option>
        ))}
      </select>

      <label className="adm-check">
        <input
          type="checkbox"
          checked={filters.flagged ?? false}
          onChange={(event) =>
            go({ flagged: event.target.checked || undefined })
          }
        />
        Flagged
      </label>
      <label className="adm-check">
        <input
          type="checkbox"
          checked={filters.sponsor ?? false}
          onChange={(event) =>
            go({ sponsor: event.target.checked || undefined })
          }
        />
        Sponsor
      </label>

      <details className="adm-more">
        <summary className="adm-btn">
          <SlidersHorizontal aria-hidden="true" />
          Ranges{active > 0 && ` (${active})`}
        </summary>
        <form
          // Starts again from the URL when that changes.
          key={ranges.join()}
          className="adm-ranges"
          onSubmit={(event) => {
            event.preventDefault();
            applyRanges(new FormData(event.currentTarget));
            event.currentTarget.closest("details")?.removeAttribute("open");
          }}
        >
          <fieldset>
            <legend>Joined (UTC)</legend>
            <input
              className="adm-input"
              type="date"
              name="joined_from"
              aria-label="Joined from"
              defaultValue={filters.joined_from}
            />
            <span aria-hidden="true">to</span>
            <input
              className="adm-input"
              type="date"
              name="joined_to"
              aria-label="Joined until"
              defaultValue={filters.joined_to}
            />
          </fieldset>
          {RANGES.map(({ label, min, max }) => (
            <fieldset key={label}>
              <legend>{label}</legend>
              <input
                className="adm-input"
                type="number"
                min={0}
                max={2_147_483_647}
                name={min}
                placeholder="Min"
                aria-label={`${label}, minimum`}
                defaultValue={filters[min]}
              />
              <span aria-hidden="true">to</span>
              <input
                className="adm-input"
                type="number"
                min={0}
                max={2_147_483_647}
                name={max}
                placeholder="Max"
                aria-label={`${label}, maximum`}
                defaultValue={filters[max]}
              />
            </fieldset>
          ))}
          <button type="submit" className="adm-btn" data-primary>
            Apply ranges
          </button>
        </form>
      </details>
    </div>
  );
}
