/**
 * Fills a player's place (country, region, city, college) from their public
 * GitHub profile when they sign in, so the place boards aren't empty until
 * everyone visits Settings.
 *
 * Only what the player wrote on GitHub is used (location, company, bio), and
 * a place they saved in Settings (place_source = 'user') is never touched.
 * A place that came from GitHub follows the profile: it's refreshed on each
 * sign-in and cleared when the profile no longer says it.
 */
import { revalidateTag } from "next/cache";
import { supabaseAdmin } from "@/lib/supabase";
import { LEADERBOARD_PLACES_TAG } from "@/lib/leaderboard-places";
import {
  collegeFromGitHub,
  isConfidentCollege,
  parseGitHubLocation,
} from "@/lib/places";

export type PlaceFields = {
  country: string | null;
  region: string | null;
  city: string | null;
  college: string | null;
};

/** Postgres "undefined column": a migration hasn't been applied yet. */
const UNDEFINED_COLUMN = "42703";

/** The place a GitHub profile points to; every field null when it says nothing. */
export function placeFromGitHubProfile(profile: {
  location?: unknown;
  company?: unknown;
  bio?: unknown;
}): PlaceFields {
  const where = parseGitHubLocation(profile.location);
  const college = collegeFromGitHub(profile.company, profile.bio);
  return {
    country: where.country ?? null,
    region: where.country ? (where.region ?? null) : null,
    city: where.country ? (where.city ?? null) : null,
    college: college && isConfidentCollege(college) ? college : null,
  };
}

function samePlace(a: PlaceFields, b: PlaceFields): boolean {
  return (
    a.country === b.country &&
    a.region === b.region &&
    a.city === b.city &&
    a.college === b.college
  );
}

/**
 * Saves the GitHub place for a signed-in player unless they chose their own.
 * Returns what it did. Never throws: sign-in must not fail over this.
 */
export async function autofillPlaceFromGitHub(
  userId: string,
  profile: { location?: unknown; company?: unknown; bio?: unknown }
): Promise<"saved" | "cleared" | "unchanged" | "skipped"> {
  try {
    const { data, error } = await supabaseAdmin
      .from("users")
      .select("country, region, city, college, place_source")
      .eq("id", userId)
      .maybeSingle();
    if (error) {
      if (error.code !== UNDEFINED_COLUMN) {
        console.error("[place] Autofill lookup failed:", error.code);
      }
      return "skipped";
    }
    if (!data || data.place_source === "user") return "skipped";

    const stored: PlaceFields = {
      country: data.country ?? null,
      region: data.region ?? null,
      city: data.city ?? null,
      college: data.college ?? null,
    };
    const next = placeFromGitHubProfile(profile);
    const empty = !next.country && !next.college;

    // Nothing on GitHub and nothing filled before: leave the row alone.
    if (empty && data.place_source !== "github") return "unchanged";
    if (samePlace(stored, next) && (empty || data.place_source === "github")) {
      return "unchanged";
    }

    // Settings can be saved after the initial read. Check ownership again
    // inside the update so a concurrent user choice always wins.
    const { data: saved, error: saveError } = await supabaseAdmin
      .from("users")
      .update({ ...next, place_source: empty ? null : "github" })
      .eq("id", userId)
      .or("place_source.is.null,place_source.eq.github")
      .select("id")
      .maybeSingle();
    if (saveError) {
      console.error("[place] Autofill save failed:", saveError.code);
      return "skipped";
    }
    if (!saved) return "skipped";
    try {
      revalidateTag(LEADERBOARD_PLACES_TAG, { expire: 0 });
    } catch {
      // Saved; the boards catch up within 10 minutes.
    }
    return empty ? "cleared" : "saved";
  } catch (error) {
    console.error("[place] Autofill failed (non-fatal):", error);
    return "skipped";
  }
}
