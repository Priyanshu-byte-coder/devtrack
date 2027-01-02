"use client";

import { useId, useState } from "react";
import {
  NO_REGION,
  pickCountries,
  type PlaceFilters,
} from "@/lib/admin/filters";
import type { PlaceOptions } from "@/lib/admin/types";
import { countryName, normalizeCollegeKey } from "@/lib/places";
import Popover from "./Popover";

type Change = (change: PlaceFilters) => void;

interface Props {
  value: PlaceFilters;
  options: PlaceOptions;
  onChange: Change;
}

function CountryPicker({ value, options, onChange }: Props) {
  const picked = value.countries ?? [];
  const label =
    picked.length === 0
      ? "Any country"
      : picked.length === 1
        ? countryName(picked[0])
        : `${picked.length} countries`;
  return (
    <Popover label={label} className="adm-pop--list">
      <fieldset>
        <legend className="sr-only">Countries</legend>
        {options.countries.length === 0 && <p>No player has set one yet.</p>}
        {options.countries.map(({ country, players }) => (
          <label key={country} className="adm-option">
            <input
              type="checkbox"
              checked={picked.includes(country)}
              onChange={(event) =>
                onChange(
                  pickCountries(
                    value,
                    event.target.checked
                      ? [...picked, country]
                      : picked.filter((code) => code !== country)
                  )
                )
              }
            />
            <span>{countryName(country)}</span>
            <small>{players}</small>
          </label>
        ))}
      </fieldset>
    </Popover>
  );
}

const inCountries = (value: PlaceFilters, country: string) =>
  !value.countries?.length || value.countries.includes(country);

/** Picking a state also picks its country: names repeat between countries. */
function StatePicker({ value, options, onChange }: Props) {
  const regions = options.regions.filter((r) => inCountries(value, r.country));
  const id = (country: string, region: string) =>
    JSON.stringify([country, region.toLowerCase()]);
  const current = value.region
    ? id(value.countries?.[0] ?? "", value.region)
    : "";
  const oneCountry = value.countries?.length === 1;
  return (
    <select
      className="adm-input"
      aria-label="State"
      value={current}
      onChange={(event) => {
        const picked = regions.find(
          (r) => id(r.country, r.region) === event.target.value
        );
        onChange({
          countries: picked ? [picked.country] : value.countries,
          region: picked?.region,
          city: undefined,
        });
      }}
    >
      <option value="">Any state</option>
      {value.region &&
        !regions.some((r) => id(r.country, r.region) === current) && (
          <option value={current}>
            {value.region === NO_REGION ? "No state set" : value.region}
          </option>
        )}
      {regions.map(({ country, region, players }) => (
        <option key={id(country, region)} value={id(country, region)}>
          {region}
          {!oneCountry && `, ${countryName(country)}`} ({players})
        </option>
      ))}
    </select>
  );
}

/** Suggests colleges while typing, and filters once one is picked. */
function CollegePicker({ value, options, onChange }: Props) {
  const listId = useId();
  const name =
    options.colleges.find(({ key }) => key === value.college)?.name ??
    value.college ??
    "";
  const [text, setText] = useState(name);
  const [lastName, setLastName] = useState(name);
  if (name !== lastName) {
    setLastName(name);
    setText(name);
  }
  return (
    <>
      <input
        type="search"
        className="adm-input adm-college"
        list={listId}
        aria-label="College"
        placeholder="Any college"
        autoComplete="off"
        value={text}
        onChange={(event) => {
          const typed = event.target.value;
          setText(typed);
          const key = normalizeCollegeKey(typed);
          if (key === (value.college ?? "")) return;
          if (!key) onChange({ college: undefined });
          else if (options.colleges.some((c) => c.key === key))
            onChange({ college: key });
        }}
        // Half a name filters by nothing: show what the list is filtered by.
        onBlur={() => setText(name)}
      />
      <datalist id={listId}>
        {options.colleges.map(({ key, name: college, players }) => (
          <option key={key} value={college}>
            {players === 1 ? "1 player" : `${players} players`}
          </option>
        ))}
      </datalist>
    </>
  );
}

export default function PlacePicker(props: Props) {
  return (
    <>
      <CountryPicker {...props} />
      <StatePicker {...props} />
      <CollegePicker {...props} />
    </>
  );
}
