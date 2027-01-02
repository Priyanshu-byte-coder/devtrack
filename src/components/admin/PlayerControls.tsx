"use client";

import { Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  MAX_INTEGER,
  PLACE_STATE_LABEL,
  PLACE_STATES,
  playersHref,
  RANGE_KEYS,
  RANGES,
  type PlaceState,
  type PlayerFilters,
} from "@/lib/admin/filters";
import {
  STATUSES,
  STATUS_LABEL,
  type PlaceOptions,
  type PlayerStatus,
} from "@/lib/admin/types";
import PlacePicker from "./PlacePicker";
import Popover from "./Popover";
import { useFilters } from "./use-filters";

const SEARCH_DELAY_MS = 300;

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
        c.region?.toLowerCase() === filters.region.toLowerCase())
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

/**
 * The filters that need typing or picking. Every change goes to the URL and
 * the server sends the new rows.
 */
export default function PlayerControls({
  filters,
  options,
}: {
  filters: PlayerFilters;
  options: PlaceOptions;
}) {
  const { shown, pending, go, current } = useFilters(filters, playersHref);
  const change = (next: Partial<PlayerFilters>) => go({ ...next, page: 1 });
  const [query, setQuery] = useState(filters.q ?? "");
  const search = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // Back, a quick view or "Clear all" changed the search from outside.
  const [lastQuery, setLastQuery] = useState(filters.q);
  if (filters.q !== lastQuery) {
    setLastQuery(filters.q);
    if ((filters.q ?? "") !== query.trim()) setQuery(filters.q ?? "");
  }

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
      search.current?.focus();
    };
    document.addEventListener("keydown", focusSearch);
    return () => {
      document.removeEventListener("keydown", focusSearch);
      clearTimeout(timer.current);
    };
  }, []);

  const searchFor = (text: string) => {
    clearTimeout(timer.current);
    const q = text.trim() || undefined;
    if (q !== current.current.q) go({ q, page: 1 }, { replace: true });
  };

  const more = MORE_KEYS.filter((key) => shown[key] !== undefined).length;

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

      <PlacePicker value={shown} options={options} onChange={change} />

      <select
        className="adm-input"
        aria-label="Board status"
        value={shown.status ?? ""}
        onChange={(event) =>
          change({ status: (event.target.value as PlayerStatus) || undefined })
        }
      >
        <option value="">Any status</option>
        {STATUSES.map((status) => (
          <option key={status} value={status}>
            {STATUS_LABEL[status]}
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
              filters={shown}
              options={options}
              onApply={(next) => {
                change(next);
                close();
              }}
            />
          </>
        )}
      </Popover>
    </div>
  );
}
