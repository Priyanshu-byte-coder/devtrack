"use client";

import { useEffect, useId, useMemo, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { toast } from "sonner";
import { serverMessage } from "@/i18n/server-message";
import { WidgetMessage } from "@/components/dashboard/Widget";
import { Field } from "@/components/settings/SettingsParts";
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

/**
 * Country, state, city and college for the place leaderboards. When
 * nothing is set yet, the fields start from the GitHub profile, and nothing
 * is saved until the player presses Save.
 */
export default function LeaderboardPlaceSettings() {
  const id = useId();
  const t = useTranslations("hq.settings.place");
  const common = useTranslations("common");
  const locale = useLocale();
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
        toast.error(serverMessage(locale, data.error, t("saveFailed")));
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
      toast.success(t("saved"));
    } catch {
      toast.error(t("saveFailed"));
    } finally {
      setSaving(false);
    }
  }

  if (status === "loading") return <p role="status">{common("loading")}</p>;
  if (status === "unavailable") return null;
  if (status === "error") {
    return <WidgetMessage error>{t("loadFailed")}</WidgetMessage>;
  }

  const set = (part: Partial<Place>) =>
    setPlace((prev) => ({ ...prev, ...part }));
  const india = place.country === "IN";

  return (
    <div className="set-group">
      <h3 className="nd-h3">{t("title")}</h3>
      {suggested && (
        <p role="status" className="dash-ink text-[17px] [--ink:var(--c-gold)]">
          {t("suggested")}
        </p>
      )}

      <div className="set-fields">
        <Field label={t("country")} htmlFor={`${id}-country`}>
          <select
            id={`${id}-country`}
            value={place.country}
            onChange={(event) =>
              set({ country: event.target.value, region: "", city: "" })
            }
          >
            <option value="">{t("notSet")}</option>
            {countries.map((country) => (
              <option key={country.code} value={country.code}>
                {country.name}
              </option>
            ))}
          </select>
        </Field>

        <Field
          label={india ? t("state") : t("region")}
          htmlFor={`${id}-region`}
        >
          {india ? (
            <select
              id={`${id}-region`}
              value={place.region}
              onChange={(event) => set({ region: event.target.value })}
            >
              <option value="">{t("notSet")}</option>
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
              placeholder={
                place.country
                  ? t("example", { name: "California" })
                  : t("pickCountry")
              }
              onChange={(event) => set({ region: event.target.value })}
            />
          )}
        </Field>

        <Field label={t("city")} htmlFor={`${id}-city`}>
          <input
            id={`${id}-city`}
            type="text"
            list={`${id}-cities`}
            value={place.city}
            disabled={!place.country}
            maxLength={MAX_REGION_LENGTH}
            placeholder={
              place.country
                ? t("example", { name: "Ahmedabad" })
                : t("pickCountry")
            }
            onChange={(event) => set({ city: event.target.value })}
          />
          <datalist id={`${id}-cities`}>
            {cityOptions.map((city) => (
              <option key={city} value={city} />
            ))}
          </datalist>
        </Field>

        <Field label={t("college")} htmlFor={`${id}-college`}>
          <input
            id={`${id}-college`}
            type="text"
            list={`${id}-colleges`}
            value={place.college}
            maxLength={MAX_COLLEGE_LENGTH}
            placeholder={t("example", { name: "Nirma University" })}
            onChange={(event) => set({ college: event.target.value })}
          />
          <datalist id={`${id}-colleges`}>
            {colleges.map((college) => (
              <option key={college} value={college} />
            ))}
          </datalist>
        </Field>
      </div>

      <p className="nd-note">{t("note")}</p>
      <div className="nd-row">
        <button
          type="button"
          onClick={save}
          disabled={saving || !changed}
          className="nd-btn"
        >
          {saving ? common("saving") : t("save")}
        </button>
        {changed && !saving && (
          <button
            type="button"
            onClick={() => {
              setPlace(saved);
              setSuggested(false);
            }}
            className="nd-btn nd-btn-alt"
          >
            {t("undo")}
          </button>
        )}
      </div>
    </div>
  );
}
