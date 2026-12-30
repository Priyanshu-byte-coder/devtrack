import { countryName } from "@/lib/places";
import {
  PLACE_KINDS,
  viewerGroups,
  type PlaceFilter,
  type PlaceKind,
  type PlaceScope,
} from "@/lib/leaderboard-places";

/**
 * How the leaderboard's navigation finds its way: which board a scope tab
 * opens, and the trail from World down to the open board.
 */

/** Words a `by=` link may use for each kind of place, plurals included. */
const KIND_ALIASES: Record<string, PlaceKind> = {
  country: "country",
  countries: "country",
  state: "state",
  states: "state",
  region: "state",
  regions: "state",
  city: "city",
  cities: "city",
  college: "college",
  colleges: "college",
};

/**
 * The kind of place a `by=` link ranks. The menu labels are plural
 * ("Cities"), so `?by=cities` works as well as `?by=city`; anything else is
 * null and the page shows its default.
 */
export function parsePlaceKind(value: string | undefined): PlaceKind | null {
  if (!value) return null;
  const key = value.trim().toLowerCase();
  // Own keys only: "constructor" is not a kind of place.
  return Object.hasOwn(KIND_ALIASES, key) ? KIND_ALIASES[key] : null;
}

/**
 * The board of one kind that contains the open board: India for a city in
 * India, Gujarat for Ahmedabad, Gujarat. The open board itself at its own
 * level. Null when the open board has no such parent (a college has no
 * city, the world has no country).
 */
export function boardAncestor(
  open: PlaceFilter,
  kind: PlaceKind
): PlaceFilter | null {
  if (open.college)
    return kind === "college" ? { college: open.college } : null;
  const country = open.country;
  if (!country) return null;
  if (kind === "country") return { country };
  if (kind === "state") {
    return open.region ? { country, region: open.region } : null;
  }
  if (kind === "city") {
    return open.city
      ? {
          country,
          // A blank region ("") is its own board: keep it.
          ...(open.region !== undefined && { region: open.region }),
          city: open.city,
        }
      : null;
  }
  return null;
}

/**
 * Where a scope tab (Country, State, City, College) goes from the open
 * board: up to the open board's own country or state, else the viewer's own
 * board of that kind, else null for that kind's picker.
 */
export function scopeTabFilter(
  kind: PlaceKind,
  open: PlaceFilter,
  viewerPlace: PlaceFilter | null
): PlaceFilter | null {
  return boardAncestor(open, kind) ?? viewerGroups(viewerPlace)[kind] ?? null;
}

export type TrailStep = {
  scope: PlaceScope;
  /** The step's own board: {} for the world. */
  filter: PlaceFilter;
  /** Its name in a few words: "World", "India", "Gujarat", "Ahmedabad". */
  label: string;
};

/**
 * The trail from World to the open board, the open board last:
 * World › India › Gujarat › Ahmedabad. A college stands on its own under
 * World, and a city with no state skips the state step.
 */
export function boardTrail(open: PlaceFilter): TrailStep[] {
  const trail: TrailStep[] = [{ scope: "world", filter: {}, label: "World" }];
  if (open.college) {
    trail.push({
      scope: "college",
      filter: { college: open.college },
      label: open.college,
    });
    return trail;
  }
  for (const kind of PLACE_KINDS) {
    if (kind === "college") continue;
    const filter = boardAncestor(open, kind);
    if (!filter) continue;
    trail.push({ scope: kind, filter, label: stepLabel(filter, kind) });
  }
  return trail;
}

function stepLabel(filter: PlaceFilter, kind: PlaceKind): string {
  if (kind === "country") return countryName(filter.country ?? "");
  if (kind === "state") return filter.region ?? "";
  if (kind === "city") return filter.city ?? "";
  return filter.college ?? "";
}
