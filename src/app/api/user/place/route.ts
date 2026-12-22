/**
 * GET /api/user/place
 *   The signed-in player's country, region, city and college for the place
 *   leaderboards, plus `suggestion`: what their GitHub profile's
 *   location, company and bio point to, and the colleges already on the
 *   board (so people pick one spelling). Nothing is saved until they confirm.
 *   `source` says where the saved place came from ("github", "user" or null).
 *
 * PUT /api/user/place
 *   Saves { country, region, city, college }. Each is optional; null or ""
 *   clears it. Changing the country clears a region and city that weren't
 *   sent with it, and a city needs a country.
 */
import { revalidateTag } from "next/cache";
import { type NextRequest, NextResponse } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { authOptions } from "@/lib/auth";
import { supabaseAdmin } from "@/lib/supabase";
import { resolveAppUser } from "@/lib/resolve-user";
import {
  demoSavedPlace,
  isLeaderboardDemo,
  saveDemoPlace,
} from "@/lib/leaderboard-demo";
import { githubRequest } from "@/lib/github-request";
import { cacheDelete } from "@/lib/metrics-cache";
import {
  LEADERBOARD_PLACES_TAG,
  loadBoardPlaces,
  loadViewerPlace,
} from "@/lib/leaderboard-places";
import {
  collegeFromGitHub,
  isBlockedPlaceName,
  parseCity,
  parseCollege,
  parseCountry,
  parseGitHubLocation,
  parseRegion,
} from "@/lib/places";

export const dynamic = "force-dynamic";

/** Place names are public, so some can't be used (see isBlockedPlaceName). */
const NAME_REFUSED = "That name can't be shown on the public boards";

/** Postgres "undefined column": the migration hasn't been applied yet. */
const UNDEFINED_COLUMN = "42703";

type Place = {
  country: string | null;
  region: string | null;
  city: string | null;
  college: string | null;
};

async function currentUser() {
  const session = await getServerSession(authOptions);
  if (!session?.githubId) return { session: null, user: null };
  // Local leaderboard demo: no database; the player is their login.
  if (isLeaderboardDemo()) {
    return { session, user: { id: session.githubLogin || "demo" } };
  }
  const user = await resolveAppUser(session.githubId, session.githubLogin);
  return { session, user };
}

async function loadPlace(userId: string) {
  if (isLeaderboardDemo()) {
    const place = demoSavedPlace(userId) ?? (await loadViewerPlace(userId));
    return {
      data: {
        country: place?.country ?? null,
        region: place?.region ?? null,
        city: place?.city ?? null,
        college: place?.college ?? null,
        place_source: place ? "user" : null,
      },
      error: null,
    };
  }
  return supabaseAdmin
    .from("users")
    .select("country, region, city, college, place_source")
    .eq("id", userId)
    .single();
}

/** What the GitHub profile says, or {} when it can't be read. */
async function githubSuggestion(token: string | undefined) {
  if (!token) return {};
  try {
    const res = await githubRequest("https://api.github.com/user", {
      headers: { authorization: `Bearer ${token}` },
      cache: "no-store",
    });
    if (!res.ok) return {};
    const profile = (await res.json()) as {
      location?: unknown;
      company?: unknown;
      bio?: unknown;
    };
    const college = collegeFromGitHub(profile.company, profile.bio);
    return {
      ...parseGitHubLocation(profile.location),
      ...(college && { college }),
    };
  } catch {
    return {};
  }
}

export async function GET() {
  const { session, user } = await currentUser();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const { data, error } = await loadPlace(user.id);
  if (error) {
    if (error.code === UNDEFINED_COLUMN) {
      return NextResponse.json({ available: false });
    }
    return NextResponse.json(
      { error: "Failed to load your place" },
      { status: 500 }
    );
  }

  const place: Place = {
    country: data?.country ?? null,
    region: data?.region ?? null,
    city: data?.city ?? null,
    college: data?.college ?? null,
  };
  const [suggestion, places] = await Promise.all([
    // Only asked for while nothing is set: it's a starting point.
    !place.country && !place.college
      ? githubSuggestion(session.accessToken)
      : Promise.resolve({}),
    loadBoardPlaces(),
  ]);

  return NextResponse.json({
    available: true,
    ...place,
    // "github": filled at sign-in from the profile; "user": saved in
    // Settings; null: never set. The dashboard prompt reads this.
    source: data?.place_source ?? null,
    suggestion,
    colleges: places.colleges.map((college) => college.name),
    cities: places.cities.map(({ country, region, city }) => ({
      country,
      region,
      city,
    })),
  });
}

export async function PUT(req: NextRequest) {
  const { session, user } = await currentUser();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 });
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json(
      { error: "Invalid request body" },
      { status: 400 }
    );
  }
  const input = body as Record<string, unknown>;
  const cleared = (value: unknown) => value === null || value === "";

  const stored = await loadPlace(user.id);
  if (stored.error) {
    return NextResponse.json(
      stored.error.code === UNDEFINED_COLUMN
        ? { error: "Places aren't available yet" }
        : { error: "Failed to load your place" },
      { status: stored.error.code === UNDEFINED_COLUMN ? 503 : 500 }
    );
  }

  const updates: Partial<Place> = {};

  if ("country" in input) {
    if (cleared(input.country)) {
      updates.country = null;
    } else {
      const country = parseCountry(input.country);
      if (!country) {
        return NextResponse.json({ error: "Unknown country" }, { status: 400 });
      }
      updates.country = country;
    }
    // A region and a city belong to their country.
    if (updates.country !== stored.data?.country) {
      if (!("region" in input)) updates.region = null;
      if (!("city" in input)) updates.city = null;
    }
  }

  if ("region" in input) {
    const country =
      "country" in updates ? updates.country : (stored.data?.country ?? null);
    if (cleared(input.region) || !country) {
      updates.region = null;
    } else {
      const region = parseRegion(country, input.region);
      if (!region) {
        return NextResponse.json(
          {
            error:
              country === "IN"
                ? "Pick an Indian state or union territory"
                : typeof input.region === "string" &&
                    isBlockedPlaceName(input.region)
                  ? NAME_REFUSED
                  : "Region must be 1 to 80 characters",
          },
          { status: 400 }
        );
      }
      updates.region = region;
    }
  }

  if ("city" in input) {
    const country =
      "country" in updates ? updates.country : (stored.data?.country ?? null);
    if (cleared(input.city) || !country) {
      updates.city = null;
    } else {
      const city = parseCity(input.city);
      if (!city) {
        return NextResponse.json(
          {
            error:
              typeof input.city === "string" && isBlockedPlaceName(input.city)
                ? NAME_REFUSED
                : "City must be 1 to 80 characters",
          },
          { status: 400 }
        );
      }
      updates.city = city;
    }
  }

  if ("college" in input) {
    if (cleared(input.college)) {
      updates.college = null;
    } else {
      const college = parseCollege(input.college);
      if (!college) {
        return NextResponse.json(
          {
            error:
              typeof input.college === "string" &&
              isBlockedPlaceName(input.college)
                ? NAME_REFUSED
                : "College must be 2 to 120 characters",
          },
          { status: 400 }
        );
      }
      updates.college = college;
    }
  }

  if (Object.keys(updates).length > 0) {
    const { error } = isLeaderboardDemo()
      ? (saveDemoPlace(user.id, { ...stored.data, ...updates } as Place),
        {
          error: null,
        })
      : // Their own choice from now on: sign-in stops filling it from GitHub.
        await supabaseAdmin
          .from("users")
          .update({ ...updates, place_source: "user" })
          .eq("id", user.id);
    if (error) {
      console.error("[place] Failed to save:", error);
      return NextResponse.json(
        { error: "Failed to save your place" },
        { status: 500 }
      );
    }
    try {
      revalidateTag(LEADERBOARD_PLACES_TAG, { expire: 0 });
      await cacheDelete(`settings:${user.id}`);
    } catch (err) {
      // Saved; the boards catch up within 10 minutes.
      console.error("[place] Failed to clear caches:", err);
    }
  }

  return NextResponse.json({
    country:
      updates.country !== undefined
        ? updates.country
        : (stored.data?.country ?? null),
    region:
      updates.region !== undefined
        ? updates.region
        : (stored.data?.region ?? null),
    city:
      updates.city !== undefined ? updates.city : (stored.data?.city ?? null),
    college:
      updates.college !== undefined
        ? updates.college
        : (stored.data?.college ?? null),
  });
}
