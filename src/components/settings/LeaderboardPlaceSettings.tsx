"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { nativeSelectClass } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import {
  INDIA_STATES,
  MAX_COLLEGE_LENGTH,
  MAX_REGION_LENGTH,
  listCountries,
} from "@/lib/places";

type Place = {
  country: string;
  region: string;
  city: string;
  college: string;
};

type BoardCity = { country: string; region: string | null; city: string };

type PlaceResponse =
  | { available: false }
  | {
      available: true;
      country: string | null;
      region: string | null;
      city: string | null;
      college: string | null;
      suggestion: {
        country?: string;
        region?: string;
        city?: string;
        college?: string;
      };
      colleges: string[];
      cities?: BoardCity[];
    };

const EMPTY: Place = { country: "", region: "", city: "", college: "" };

const fieldClass =
  "px-frame h-9 w-full bg-[var(--control)] px-2.5 text-sm text-[var(--card-foreground)] hover:bg-[var(--control-hover)]";

/**
 * Country, state, city and college for the place leaderboards. When
 * nothing is set yet, the fields start from the GitHub profile, and nothing
 * is saved until the player presses Save.
 */
export default function LeaderboardPlaceSettings() {
  const id = useId();
  const countries = useMemo(() => listCountries(), []);
  const [status, setStatus] = useState<
    "loading" | "ready" | "unavailable" | "error"
  >("loading");
  const [saved, setSaved] = useState<Place>(EMPTY);
  const [place, setPlace] = useState<Place>(EMPTY);
  const [colleges, setColleges] = useState<string[]>([]);
  const [cities, setCities] = useState<BoardCity[]>([]);
  const [suggested, setSuggested] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/user/place")
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((data: PlaceResponse) => {
        if (cancelled) return;
        if (!data.available) {
          setStatus("unavailable");
          return;
        }
        const current: Place = {
          country: data.country ?? "",
          region: data.region ?? "",
          city: data.city ?? "",
          college: data.college ?? "",
        };
        setSaved(current);
        setColleges(data.colleges ?? []);
        setCities(data.cities ?? []);
        const hint = data.suggestion ?? {};
        if (!current.country && !current.college && Object.keys(hint).length) {
          setPlace({
            country: hint.country ?? "",
            region: hint.region ?? "",
            city: hint.city ?? "",
            college: hint.college ?? "",
          });
          setSuggested(true);
        } else {
          setPlace(current);
        }
        setStatus("ready");
      })
      .catch(() => {
        if (!cancelled) setStatus("error");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const changed =
    place.country !== saved.country ||
    place.region !== saved.region ||
    place.city !== saved.city ||
    place.college !== saved.college;

  // Cities already on the board in the chosen country (and state), so
  // players pick the same spelling.
  const cityOptions = useMemo(
    () =>
      cities
        .filter(
          (c) =>
            c.country === place.country &&
            (!place.region ||
              !c.region ||
              c.region.toLowerCase() === place.region.toLowerCase())
        )
        .map((c) => c.city),
    [cities, place.country, place.region]
  );

  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/user/place", {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          country: place.country || null,
          region: place.region.trim() || null,
          city: place.city.trim() || null,
          college: place.college.trim() || null,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.error ?? "Couldn't save your place");
        return;
      }
      const next: Place = {
        country: data.country ?? "",
        region: data.region ?? "",
        city: data.city ?? "",
        college: data.college ?? "",
      };
      setSaved(next);
      setPlace(next);
      setSuggested(false);
      toast.success("Place saved");
    } catch {
      toast.error("Couldn't save your place");
    } finally {
      setSaving(false);
    }
  }

  if (status === "loading") {
    return <p className="text-sm text-[var(--muted-foreground)]">Loading…</p>;
  }
  if (status === "unavailable") return null;
  if (status === "error") {
    return (
      <p className="text-sm text-[var(--muted-foreground)]">
        Couldn&apos;t load your place. Refresh to try again.
      </p>
    );
  }

  const india = place.country === "IN";

  return (
    <div>
      <h3 className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--card-foreground)]">
        Your place
      </h3>
      <p className="mt-1 text-sm text-[var(--muted-foreground)]">
        Rank on your country&apos;s, state&apos;s, city&apos;s and
        college&apos;s boards. Shown on the public leaderboard while you&apos;re
        on it. All optional.
      </p>
      {suggested && (
        <p
          role="status"
          className="mt-3 text-sm text-[var(--accent-secondary)]"
        >
          Filled in from your GitHub profile. Check it, then save.
        </p>
      )}

      <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="min-w-0">
          <label
            htmlFor={`${id}-country`}
            className="block font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
          >
            Country
          </label>
          <select
            id={`${id}-country`}
            value={place.country}
            onChange={(event) =>
              setPlace((prev) => ({
                ...prev,
                country: event.target.value,
                region: "",
                city: "",
              }))
            }
            className={cn(nativeSelectClass, fieldClass, "mt-1")}
          >
            <option value="">Not set</option>
            {countries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </div>

        <div className="min-w-0">
          <label
            htmlFor={`${id}-region`}
            className="block font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
          >
            {india ? "State" : "State or region"}
          </label>
          {india ? (
            <select
              id={`${id}-region`}
              value={place.region}
              onChange={(event) =>
                setPlace((prev) => ({ ...prev, region: event.target.value }))
              }
              className={cn(nativeSelectClass, fieldClass, "mt-1")}
            >
              <option value="">Not set</option>
              {INDIA_STATES.map((state) => (
                <option key={state} value={state}>
                  {state}
                </option>
              ))}
            </select>
          ) : (
            <input
              id={`${id}-region`}
              type="text"
              value={place.region}
              disabled={!place.country}
              maxLength={MAX_REGION_LENGTH}
              placeholder={place.country ? "e.g. California" : "Pick a country"}
              onChange={(event) =>
                setPlace((prev) => ({ ...prev, region: event.target.value }))
              }
              className={cn(fieldClass, "mt-1 disabled:opacity-60")}
            />
          )}
        </div>

        <div className="min-w-0">
          <label
            htmlFor={`${id}-city`}
            className="block font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
          >
            City
          </label>
          <input
            id={`${id}-city`}
            type="text"
            list={`${id}-cities`}
            value={place.city}
            disabled={!place.country}
            maxLength={MAX_REGION_LENGTH}
            placeholder={place.country ? "e.g. Ahmedabad" : "Pick a country"}
            onChange={(event) =>
              setPlace((prev) => ({ ...prev, city: event.target.value }))
            }
            className={cn(fieldClass, "mt-1 disabled:opacity-60")}
          />
          <datalist id={`${id}-cities`}>
            {cityOptions.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>
        </div>

        <div className="min-w-0">
          <label
            htmlFor={`${id}-college`}
            className="block font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
          >
            College
          </label>
          <input
            id={`${id}-college`}
            type="text"
            list={`${id}-colleges`}
            value={place.college}
            maxLength={MAX_COLLEGE_LENGTH}
            placeholder="e.g. Nirma University"
            onChange={(event) =>
              setPlace((prev) => ({ ...prev, college: event.target.value }))
            }
            className={cn(fieldClass, "mt-1")}
          />
          <datalist id={`${id}-colleges`}>
            {colleges.map((college) => (
              <option key={college} value={college} />
            ))}
          </datalist>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          onClick={save}
          disabled={saving || !changed}
        >
          {saving ? "Saving…" : "Save place"}
        </Button>
        {changed && !saving && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            onClick={() => {
              setPlace(saved);
              setSuggested(false);
            }}
          >
            Undo
          </Button>
        )}
      </div>
    </div>
  );
}
