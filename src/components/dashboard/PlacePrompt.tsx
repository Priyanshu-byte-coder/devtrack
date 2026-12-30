"use client";

import Link from "@/components/Link";
import { useEffect, useState } from "react";
import PixelArt from "@/components/pixel/PixelArt";
import { boardWelcomePending } from "@/components/dashboard/BoardWelcome";
import { countryName, placeLabel } from "@/lib/places";

/**
 * Holds what was dismissed ("filled" or "empty") or "done" once the player
 * saved a place themselves. Any value stops the fetch on later visits.
 */
export const PLACE_PROMPT_KEY = "devtrack:place-prompt";
/** This tab's answer, so moving between dashboard pages doesn't refetch. */
const SESSION_KEY = "devtrack:place-prompt-state";
const SETTINGS_HREF = "/dashboard/settings#settings-leaderboard";

type Suggestion = {
  country?: string;
  region?: string;
  city?: string;
  college?: string;
};

export type PlaceResponse =
  | { available: false }
  | {
      available: true;
      country: string | null;
      region: string | null;
      city: string | null;
      college: string | null;
      source?: string | null;
      suggestion?: Suggestion;
    };

export type PromptState =
  | { kind: "filled"; place: string; college: string | null }
  | { kind: "empty"; hint: string | null }
  | { kind: "none" };

/** Where someone is, "Ahmedabad, Gujarat, India", from the saved fields. */
function locationLabel(p: {
  country?: string | null;
  region?: string | null;
  city?: string | null;
}): string {
  if (!p.country) return "";
  const parts = [p.city, p.region, countryName(p.country)].filter(Boolean);
  return parts.join(", ");
}

/**
 * What the prompt should say. A place the player saved in Settings needs no
 * prompt; one filled from GitHub at sign-in gets a "check it" note; no place
 * at all gets a "set it" note, naming what GitHub suggests when it can.
 */
export function promptFor(data: PlaceResponse): PromptState {
  if (!data.available) return { kind: "none" };
  if (data.source === "user") return { kind: "none" };
  const hasPlace = !!(data.country || data.college);
  if (hasPlace) {
    if (data.source !== "github") return { kind: "none" };
    return {
      kind: "filled",
      place: locationLabel(data),
      college: data.college,
    };
  }
  // Only the location is offered as a hint: colleges guessed from a bio
  // are too often wrong to name here.
  const hint = data.suggestion?.country
    ? placeLabel({
        country: data.suggestion.country,
        region: data.suggestion.region,
        city: data.suggestion.city,
      })
    : null;
  return { kind: "empty", hint: hint || null };
}

function readStorage(store: () => Storage, key: string): string | null {
  try {
    return store().getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(store: () => Storage, key: string, value: string | null) {
  try {
    if (value === null) store().removeItem(key);
    else store().setItem(key, value);
  } catch {
    // Storage blocked: the prompt just comes back next time.
  }
}

const local = () => localStorage;
const session = () => sessionStorage;

/**
 * Tells players on the leaderboard about the country, state, city and
 * college boards, once: either "we filled your place from GitHub, check
 * it" or "set your place". Shown on the dashboard until dismissed or until
 * they save a place in Settings.
 */
export default function PlacePrompt({
  publicSince,
}: {
  publicSince: string | null;
}) {
  const [state, setState] = useState<PromptState>({ kind: "none" });

  useEffect(() => {
    // One banner at a time: a brand-new player sees the welcome first.
    if (boardWelcomePending(publicSince)) return;
    if (readStorage(local, PLACE_PROMPT_KEY)) return;
    const cached = readStorage(session, SESSION_KEY);
    if (cached) {
      try {
        setState(JSON.parse(cached) as PromptState);
        return;
      } catch {
        // Fall through and ask again.
      }
    }
    let cancelled = false;
    fetch("/api/user/place")
      .then((res) => (res.ok ? res.json() : Promise.reject(res.status)))
      .then((data: PlaceResponse) => {
        if (cancelled) return;
        const next = promptFor(data);
        // A place they saved themselves: never ask again.
        if (data.available && data.source === "user") {
          writeStorage(local, PLACE_PROMPT_KEY, "done");
        } else {
          writeStorage(session, SESSION_KEY, JSON.stringify(next));
        }
        setState(next);
      })
      .catch(() => {
        // Quietly skip: this is a nudge, not a feature.
      });
    return () => {
      cancelled = true;
    };
  }, [publicSince]);

  const dismiss = () => {
    if (state.kind !== "none")
      writeStorage(local, PLACE_PROMPT_KEY, state.kind);
    writeStorage(session, SESSION_KEY, null);
    setState({ kind: "none" });
  };

  // Going to Settings: ask the server again next time, so a saved place
  // stops the prompt.
  const openSettings = () => writeStorage(session, SESSION_KEY, null);

  if (state.kind === "none") return null;

  return (
    <section
      aria-label="Place leaderboards"
      className="px-frame mb-6 flex flex-col gap-4 bg-[var(--card)] p-4 sm:flex-row sm:items-center"
    >
      <span className="hud-icon-gem shrink-0 self-start sm:self-center">
        <PixelArt icon="gem" scale={3} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent)]">
          New: place boards
        </p>
        {state.kind === "filled" ? (
          <p className="mt-1 break-words text-sm leading-6 text-[var(--card-foreground)]">
            We filled in your place from your GitHub profile:{" "}
            <strong className="font-semibold">
              {[state.place, state.college].filter(Boolean).join(" · ")}
            </strong>
            . You now also rank on those boards.{" "}
            {state.college
              ? "Wrong? Change it in Settings."
              : "Wrong, or want to add your college? Change it in Settings."}
          </p>
        ) : (
          <p className="mt-1 break-words text-sm leading-6 text-[var(--card-foreground)]">
            See how you rank in your country, state, city and college.
            {state.hint ? (
              <>
                {" "}
                Your GitHub profile says{" "}
                <strong className="font-semibold">{state.hint}</strong>.
              </>
            ) : null}{" "}
            Set your place to join those boards.
          </p>
        )}
      </div>
      <div className="-m-1 flex shrink-0 flex-wrap items-center gap-2">
        {state.kind === "filled" ? (
          <>
            <button
              type="button"
              onClick={dismiss}
              className="px-btn px-btn-sm"
            >
              Looks right
            </button>
            <Link
              href={SETTINGS_HREF}
              onClick={openSettings}
              className="px-btn px-btn-sm px-btn-ghost"
            >
              Change
            </Link>
          </>
        ) : (
          <>
            <Link
              href={SETTINGS_HREF}
              onClick={openSettings}
              className="px-btn px-btn-sm"
            >
              Set my place
            </Link>
            <button
              type="button"
              onClick={dismiss}
              className="px-btn px-btn-sm px-btn-ghost"
            >
              Not now
            </button>
          </>
        )}
      </div>
    </section>
  );
}
