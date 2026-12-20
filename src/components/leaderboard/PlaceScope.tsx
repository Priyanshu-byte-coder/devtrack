import Link from "@/components/Link";
import { arcadeTabClass, arcadeTabGroupClass } from "@/components/ui/arcade";
import PlaceSwitcher from "@/components/leaderboard/PlaceSwitcher";
import { countryName, placeLabel } from "@/lib/places";
import {
  PLACE_SCOPES,
  placeFilterKey,
  viewerGroups,
  type BoardPlaces,
  type PlaceFilter,
  type PlaceScope as Scope,
} from "@/lib/leaderboard-places";

export const SCOPE_LABELS: Record<Scope, string> = {
  world: "World",
  country: "Country",
  state: "State",
  city: "City",
  college: "College",
};

const fmt = new Intl.NumberFormat("en-US");

type Option = { filter: PlaceFilter; label: string; count: number };

/** Every board of one kind that has players, most players first. */
export function scopeOptions(scope: Scope, places: BoardPlaces): Option[] {
  switch (scope) {
    case "country":
      return places.countries.map(({ code, count }) => ({
        filter: { country: code },
        label: countryName(code),
        count,
      }));
    case "state":
      return places.regions.map(({ country, region, count }) => ({
        filter: { country, region },
        label: country === "IN" ? region : `${region}, ${countryName(country)}`,
        count,
      }));
    case "city":
      return places.cities.map(({ country, region, city, count }) => ({
        filter: { country, ...(region && { region }), city },
        label: placeLabel({ country, region, city }),
        count,
      }));
    case "college":
      return places.colleges.map(({ name, count }) => ({
        filter: { college: name },
        label: name,
        count,
      }));
    default:
      return [];
  }
}

/**
 * World · Country · State · City · College. A tab opens the viewer's own
 * board of that kind when they've set one, otherwise a picker; once a board
 * is open, a select switches to another of the same kind.
 */
export default function PlaceScope({
  scope,
  filter,
  places,
  viewerPlace,
  hrefFor,
}: {
  /** The open scope: the filter's, or the picker's. */
  scope: Scope;
  filter: PlaceFilter;
  places: BoardPlaces;
  viewerPlace: PlaceFilter | null;
  /** A link to this page with a place filter, or a scope's picker. */
  hrefFor: (filter: PlaceFilter, pickScope?: Scope) => string;
}) {
  const mine = viewerGroups(viewerPlace);
  const options = scope === "world" ? [] : scopeOptions(scope, places);
  const openKey = placeFilterKey(filter);
  const open = openKey !== "";
  if (open && !options.some((o) => placeFilterKey(o.filter) === openKey)) {
    options.unshift({ filter, label: placeLabel(filter), count: 0 });
  }

  return (
    <div className="mb-8 flex flex-wrap items-center gap-2">
      <span className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
        Players in
      </span>
      {/* Wraps on phones: in a sideways-scrolling row the College tab, often
          the open one, sat off screen. */}
      <nav aria-label="Players in" className={arcadeTabGroupClass}>
        {PLACE_SCOPES.map((item) => {
          const own = item === "world" ? {} : mine[item];
          const href =
            item === "world"
              ? hrefFor({})
              : own
                ? hrefFor(own)
                : hrefFor({}, item);
          return (
            <Link
              key={item}
              href={href}
              aria-current={item === scope ? "page" : undefined}
              className={arcadeTabClass(item === scope)}
            >
              {SCOPE_LABELS[item]}
            </Link>
          );
        })}
      </nav>

      {open && options.length > 1 && (
        <PlaceSwitcher
          label={`Switch ${SCOPE_LABELS[scope].toLowerCase()}`}
          value={hrefFor(filter)}
          options={options.map((option) => ({
            href: hrefFor(option.filter),
            label:
              option.count > 0
                ? `${option.label} (${fmt.format(option.count)})`
                : option.label,
          }))}
        />
      )}
    </div>
  );
}

/**
 * Shown instead of a board when a scope tab has no board open yet: every
 * board of that kind, and a way to add your own.
 */
export function PlacePicker({
  scope,
  places,
  hrefFor,
  signedIn,
}: {
  scope: Exclude<Scope, "world">;
  places: BoardPlaces;
  hrefFor: (filter: PlaceFilter) => string;
  signedIn: boolean;
}) {
  const options = scopeOptions(scope, places);
  const noun = SCOPE_LABELS[scope].toLowerCase();
  return (
    <section
      aria-label={`Pick a ${noun}`}
      className="px-frame bg-[var(--card)] px-4 py-6 sm:px-6"
    >
      <p className="font-pixel text-xs uppercase tracking-[0.16em] text-[var(--accent-secondary)]">
        Pick a {noun}
      </p>
      {options.length === 0 ? (
        <p className="mt-3 text-sm leading-6 text-[var(--muted-foreground)]">
          No {noun} boards yet. Players add their {noun} in Settings, and its
          board shows up here.
        </p>
      ) : (
        <ul className="mt-4 grid min-w-0 grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {options.map((option) => (
            // min-w-0: a long name truncates instead of widening the page.
            <li key={placeFilterKey(option.filter)} className="min-w-0">
              <Link
                href={hrefFor(option.filter)}
                className="px-frame flex items-center justify-between gap-3 bg-[var(--control)] px-3 py-2 text-sm text-[var(--card-foreground)] transition-colors hover:bg-[var(--control-hover)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                <span className="min-w-0 truncate">{option.label}</span>
                <span className="shrink-0 font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
                  {fmt.format(option.count)}{" "}
                  {option.count === 1 ? "player" : "players"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {signedIn && (
        <p className="mt-4 text-sm text-[var(--muted-foreground)]">
          Not listed?{" "}
          <Link
            href="/dashboard/settings#settings-leaderboard"
            className="text-[var(--accent)] underline-offset-2 hover:underline"
          >
            Add your {noun} in Settings
          </Link>{" "}
          to get your own board.
        </p>
      )}
    </section>
  );
}
