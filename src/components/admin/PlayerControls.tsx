"use client";

import { ArrowDown, ArrowUp, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef } from "react";
import Link from "@/components/Link";
import {
  MAX_INTEGER,
  NO_REGION,
  pickCountries,
  PLACE_STATE_LABEL,
  PLACE_STATES,
  RANGE_KEYS,
  RANGES,
  SORT_BY,
  SORTS,
  type PlaceState,
  type PlayerFilters,
  type Sort,
} from "@/lib/admin/filters";
import {
  STATUSES,
  STATUS_LABEL,
  type PlaceOptions,
  type PlayerStatus,
} from "@/lib/admin/types";
import { TIERS } from "@/lib/gamification/scoring";
import { countryName } from "@/lib/places";
import PlacePicker from "./PlacePicker";
import { FilterLink, usePlayerFilters } from "./PlayerFilterState";
import Popover from "./Popover";

const MORE_KEYS = [
  ...RANGE_KEYS,
  "joined_from",
  "joined_to",
  "city",
  "place",
  "flagged",
  "checked",
  "sponsor",
] as const;

/** Everything that isn't worth a place in the bar. Applied together. */
function MoreFilters({
  filters,
  options,
  onApply,
}: {
  filters: PlayerFilters;
  options: PlaceOptions;
  onApply: (change: Partial<PlayerFilters>) => void;
}) {
  const country =
    filters.countries?.length === 1 ? filters.countries[0] : undefined;
  const cities = options.cities.filter(
    (c) =>
      c.country === country &&
      (!filters.region ||
        (c.region ?? NO_REGION).toLowerCase() === filters.region.toLowerCase())
  );

  const apply = (form: FormData) => {
    const text = (key: string) => String(form.get(key) ?? "") || undefined;
    const number = (key: string) => {
      const value = text(key);
      return value === undefined ? undefined : Number(value);
    };
    const checked = text("checked");
    onApply({
      ...Object.fromEntries(RANGE_KEYS.map((key) => [key, number(key)])),
      joined_from: text("joined_from"),
      joined_to: text("joined_to"),
      // Two ways to say the same thing: the dates win.
      new: text("joined_from") ? undefined : filters.new,
      city: text("city"),
      place: text("place") as PlaceState | undefined,
      flagged: form.has("flagged") || undefined,
      sponsor: form.has("sponsor") || undefined,
      checked: checked === undefined ? undefined : checked === "1",
    });
  };

  return (
    <form
      // Starts again from the URL when that changes.
      key={MORE_KEYS.map((key) => filters[key]).join()}
      className="adm-more"
      onSubmit={(event) => {
        event.preventDefault();
        apply(new FormData(event.currentTarget));
      }}
    >
      <div className="adm-more__fields">
        <label>
          City
          <select
            className="adm-input"
            name="city"
            defaultValue={filters.city ?? ""}
            disabled={!country}
          >
            <option value="">
              {country ? "Any city" : "Choose one country first"}
            </option>
            {filters.city && !cities.some((c) => c.city === filters.city) && (
              <option>{filters.city}</option>
            )}
            {[...new Set(cities.map((c) => c.city))].map((city) => (
              <option key={city}>{city}</option>
            ))}
          </select>
        </label>
        <label>
          Place
          <select
            className="adm-input"
            name="place"
            defaultValue={filters.place ?? ""}
          >
            <option value="">Any</option>
            {PLACE_STATES.map((state) => (
              <option key={state} value={state}>
                {PLACE_STATE_LABEL[state]}
              </option>
            ))}
          </select>
        </label>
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
        <label>
          Review
          <select
            className="adm-input"
            name="checked"
            defaultValue={
              filters.checked === undefined ? "" : String(+filters.checked)
            }
          >
            <option value="">Any</option>
            <option value="0">Not checked</option>
            <option value="1">Checked</option>
          </select>
        </label>
        {RANGES.map(({ key, label }) => (
          <fieldset key={key}>
            <legend>{label}</legend>
            {(["min", "max"] as const).map((end) => (
              <input
                key={end}
                className="adm-input"
                type="number"
                min={0}
                max={MAX_INTEGER}
                name={`${key}_${end}`}
                placeholder={end === "min" ? "Min" : "Max"}
                aria-label={`${label}, ${end === "min" ? "minimum" : "maximum"}`}
                defaultValue={filters[`${key}_${end}`]}
              />
            ))}
          </fieldset>
        ))}
      </div>
      <div className="adm-more__end">
        <label className="adm-check">
          <input
            type="checkbox"
            name="flagged"
            defaultChecked={filters.flagged}
          />
          Flagged
        </label>
        <label className="adm-check">
          <input
            type="checkbox"
            name="sponsor"
            defaultChecked={filters.sponsor}
          />
          Sponsor
        </label>
        <button type="submit" className="adm-btn" data-primary>
          Apply filters
        </button>
      </div>
    </form>
  );
}

/** What is filtered now, each with the change that removes it. */
function activeFilters(filters: PlayerFilters, options: PlaceOptions) {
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
  for (const country of filters.countries ?? [])
    chips.push({
      label: `Country: ${countryName(country)}`,
      change: pickCountries(
        filters,
        filters.countries!.filter((other) => other !== country)
      ),
    });
  if (filters.region)
    add(
      filters.region === NO_REGION
        ? "No state set"
        : `State: ${filters.region}`,
      "region",
      "city"
    );
  if (filters.city) add(`City: ${filters.city}`, "city");
  if (filters.college) {
    const known = options.colleges.find(({ key }) => key === filters.college);
    add(`College: ${known?.name ?? filters.college}`, "college");
  }
  if (filters.place) add(PLACE_STATE_LABEL[filters.place], "place");
  if (filters.source) add(`Source: ${filters.source}`, "source");
  if (filters.new) add(`New in ${filters.new} days`, "new");
  if (filters.joined_from || filters.joined_to)
    add(
      range("Joined", filters.joined_from, filters.joined_to),
      "joined_from",
      "joined_to"
    );
  for (const { key, label } of RANGES) {
    const min = `${key}_min` as const;
    const max = `${key}_max` as const;
    if (filters[min] !== undefined || filters[max] !== undefined)
      add(range(label, filters[min], filters[max]), min, max);
  }
  if (filters.rank_max) add(`Top ${filters.rank_max}`, "rank_max");
  if (filters.flagged) add("Flagged", "flagged");
  if (filters.sponsor) add("Sponsor", "sponsor");
  if (filters.checked !== undefined)
    add(filters.checked ? "Checked" : "Not checked", "checked");
  return chips;
}

/** The search box, the filters, the sort on phones, and what is active. */
export default function PlayerControls({
  options,
  sources,
}: {
  options: PlaceOptions;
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
        target.closest("input:not([type=checkbox]), select, textarea, dialog")
      )
        return;
      event.preventDefault();
      box.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => document.removeEventListener("keydown", focusSearch);
  }, []);

  const more = MORE_KEYS.filter((key) => wanted[key] !== undefined).length;
  const chips = activeFilters(wanted, options);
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

        <PlacePicker value={wanted} options={options} onChange={go} />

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

        <Popover
          className="adm-pop--sheet"
          label={
            <>
              <SlidersHorizontal aria-hidden="true" />
              More filters{more > 0 && ` (${more})`}
            </>
          }
        >
          {(close) => (
            <>
              <button
                type="button"
                className="adm-btn adm-sheet-close"
                onClick={close}
              >
                <X aria-hidden="true" />
                Close
              </button>
              <MoreFilters
                filters={wanted}
                options={options}
                onApply={(change) => {
                  go(change);
                  close();
                }}
              />
            </>
          )}
        </Popover>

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
