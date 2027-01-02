"use client";

import { ArrowDown, ArrowUp, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef } from "react";
import Link from "@/components/Link";
import {
  SORT_BY,
  SORTS,
  type PlayerFilters,
  type Sort,
} from "@/lib/admin/filters";
import { STATUSES, STATUS_LABEL, type PlayerStatus } from "@/lib/admin/types";
import { TIERS } from "@/lib/gamification/scoring";
import { FilterLink, usePlayerFilters } from "./PlayerFilterState";

const RANGES = [
  { name: "Score", label: "Score", min: "score_min", max: "score_max" },
  { name: "Commits", label: "Commits", min: "commits_min", max: "commits_max" },
  {
    name: "Streak",
    label: "Streak (days)",
    min: "streak_min",
    max: "streak_max",
  },
] as const;
const RANGE_KEYS = RANGES.flatMap(({ min, max }) => [min, max]);

type Country = { code: string; name: string };

/** What is filtered now, each with the change that removes it. */
function activeFilters(filters: PlayerFilters, countries: Country[]) {
  const chips: { label: string; change: Partial<PlayerFilters> }[] = [];
  const add = (label: string, ...keys: (keyof PlayerFilters)[]) =>
    chips.push({
      label,
      change: Object.fromEntries(keys.map((key) => [key, undefined])),
    });
  const range = (name: string, min?: number | string, max?: number | string) =>
    min !== undefined && max !== undefined
      ? `${name}: ${min} to ${max}`
      : min !== undefined
        ? `${name}: from ${min}`
        : `${name}: up to ${max}`;

  if (filters.q) add(`Username: ${filters.q}`, "q");
  for (const tier of filters.tiers ?? [])
    chips.push({
      label: `Tier: ${tier}`,
      change: { tiers: filters.tiers!.filter((other) => other !== tier) },
    });
  if (filters.status) add(`Status: ${STATUS_LABEL[filters.status]}`, "status");
  if (filters.country) {
    const country = countries.find(({ code }) => code === filters.country);
    add(`Country: ${country?.name ?? filters.country}`, "country");
  }
  if (filters.source) add(`Source: ${filters.source}`, "source");
  if (filters.new) add(`New in ${filters.new} days`, "new");
  if (filters.joined_from || filters.joined_to)
    add(
      range("Joined", filters.joined_from, filters.joined_to),
      "joined_from",
      "joined_to"
    );
  for (const { name, min, max } of RANGES) {
    if (filters[min] !== undefined || filters[max] !== undefined)
      add(range(name, filters[min], filters[max]), min, max);
  }
  if (filters.rank_max) add(`Top ${filters.rank_max}`, "rank_max");
  if (filters.flagged) add("Flagged", "flagged");
  if (filters.sponsor) add("Sponsor", "sponsor");
  return chips;
}

/** The search box, the filters, the sort on phones, and what is active. */
export default function PlayerControls({
  countries,
  sources,
}: {
  countries: Country[];
  sources: string[];
}) {
  const { wanted, pending, go, query, type, search } = usePlayerFilters();
  const box = useRef<HTMLInputElement>(null);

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
      box.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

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
      new: text("joined_from") ? undefined : wanted.new,
    });
  };

  const ranges = [
    ...RANGE_KEYS,
    "joined_from" as const,
    "joined_to" as const,
  ].map((key) => wanted[key]);
  const active = ranges.filter((value) => value !== undefined).length;
  const chips = activeFilters(wanted, countries);
  // A bookmark can name a source that no player has any more.
  const knownSources =
    wanted.source && !sources.includes(wanted.source)
      ? [wanted.source, ...sources]
      : sources;
  const Arrow = wanted.dir === "asc" ? ArrowUp : ArrowDown;

  return (
    <div className="adm-filters">
      <div className="adm-controls" aria-busy={pending}>
        <form
          role="search"
          className="adm-search"
          onSubmit={(event) => {
            event.preventDefault();
            search();
          }}
        >
          <Search aria-hidden="true" />
          <input
            ref={box}
            type="search"
            value={query}
            maxLength={39}
            aria-label="Search by GitHub username"
            aria-keyshortcuts="/"
            placeholder="Search username"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => type(event.target.value)}
          />
          <kbd aria-hidden="true">/</kbd>
        </form>

        <select
          className="adm-input"
          aria-label="Board status"
          value={wanted.status ?? ""}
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
          value={wanted.country ?? ""}
          onChange={(event) => go({ country: event.target.value || undefined })}
        >
          <option value="">Any country</option>
          {countries.map(({ code, name }) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </select>

        <select
          className="adm-input"
          aria-label="Source"
          value={wanted.source ?? ""}
          onChange={(event) => go({ source: event.target.value || undefined })}
        >
          <option value="">Any source</option>
          {knownSources.map((source) => (
            <option key={source} value={source}>
              {source}
            </option>
          ))}
        </select>

        <label className="adm-check">
          <input
            type="checkbox"
            checked={wanted.flagged ?? false}
            onChange={(event) =>
              go({ flagged: event.target.checked || undefined })
            }
          />
          Flagged
        </label>
        <label className="adm-check">
          <input
            type="checkbox"
            checked={wanted.sponsor ?? false}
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
                defaultValue={wanted.joined_from}
              />
              <span aria-hidden="true">to</span>
              <input
                className="adm-input"
                type="date"
                name="joined_to"
                aria-label="Joined until"
                defaultValue={wanted.joined_to}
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
                  defaultValue={wanted[min]}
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
                  defaultValue={wanted[max]}
                />
              </fieldset>
            ))}
            <button type="submit" className="adm-btn" data-primary>
              Apply ranges
            </button>
          </form>
        </details>

        {/* The column headers sort the table; cards on phones have none. */}
        <div className="adm-sort">
          <select
            className="adm-input"
            aria-label="Sort by"
            value={wanted.sort}
            onChange={(event) => {
              const sort = event.target.value as Sort;
              go({ sort, dir: SORT_BY[sort].first });
            }}
          >
            {SORTS.map((sort) => (
              <option key={sort} value={sort}>
                Sort by {SORT_BY[sort].label.toLowerCase()}
              </option>
            ))}
          </select>
          <button
            type="button"
            className="adm-btn"
            onClick={() => go({ dir: wanted.dir === "asc" ? "desc" : "asc" })}
          >
            <Arrow aria-hidden="true" />
            {wanted.dir === "asc" ? "Ascending" : "Descending"}
          </button>
        </div>
      </div>

      <ul className="adm-tierpick" aria-label="Filter by tier">
        {TIERS.toReversed().map((tier) => {
          const picked = wanted.tiers ?? [];
          const on = picked.includes(tier);
          return (
            <li key={tier} data-tier={tier}>
              <FilterLink
                change={{
                  tiers: on
                    ? picked.filter((other) => other !== tier)
                    : TIERS.filter((t) => t === tier || picked.includes(t)),
                }}
                data-on={on || undefined}
                aria-label={`${on ? "Remove" : "Add"} tier filter: ${tier}`}
              >
                {tier}
              </FilterLink>
            </li>
          );
        })}
      </ul>
      {chips.length > 0 && (
        <ul className="adm-chips" aria-label="Active filters">
          {chips.map(({ label, change }) => (
            <li key={label}>
              <FilterLink change={change} aria-label={`Remove filter ${label}`}>
                {label}
                <X aria-hidden="true" />
              </FilterLink>
            </li>
          ))}
          <li>
            <Link href="/admin/players" scroll={false} className="adm-link">
              Clear all
            </Link>
          </li>
        </ul>
      )}
    </div>
  );
}
