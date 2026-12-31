import Link from "@/components/Link";
import PlaceSwitcher from "@/components/leaderboard/PlaceSwitcher";
import { countryName, placeLabel } from "@/lib/places";
import { signInHref } from "@/lib/sign-in-href";
import {
  placeFilterKey,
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
const SETTINGS_HREF = "/dashboard/settings#settings-leaderboard";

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
        filter: { country, region: region ?? "", city },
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
 * Under the board tabs on a place board: the open board in a select, to jump
 * to another board of the same kind (another state, city or college). It is
 * navigation, so it stays in view on a phone rather than in the filters.
 */
export function PlaceSwitchRow({
  scope,
  filter,
  places,
  hrefFor,
}: {
  scope: Exclude<Scope, "world">;
  filter: PlaceFilter;
  places: BoardPlaces;
  /** A link to this page's board for a place. */
  hrefFor: (filter: PlaceFilter) => string;
}) {
  const options = scopeOptions(scope, places);
  const openKey = placeFilterKey(filter);
  if (!options.some((o) => placeFilterKey(o.filter) === openKey)) {
    options.unshift({ filter, label: placeLabel(filter), count: 0 });
  }
  if (options.length < 2) return null;
  return (
    <div data-board={scope}>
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
  returnTo,
}: {
  scope: Exclude<Scope, "world">;
  places: BoardPlaces;
  hrefFor: (filter: PlaceFilter) => string;
  signedIn: boolean;
  /** This picker's address, to come back to after signing in. */
  returnTo: string;
}) {
  const options = scopeOptions(scope, places);
  const noun = SCOPE_LABELS[scope].toLowerCase();
  const most = options[0]?.count ?? 1;
  return (
    <section aria-label={`Pick a ${noun}`} data-board={scope}>
      {options.length === 0 ? (
        <div className="lb-notice">
          <h2 className="nd-h2">No {noun} boards yet</h2>
          <p>
            Players add their {noun} in{" "}
            <Link
              href={signedIn ? SETTINGS_HREF : signInHref(SETTINGS_HREF)}
              className="nd-link"
            >
              Settings
            </Link>
            , and its board shows up here.
          </p>
        </div>
      ) : (
        <ul className="lb-picker">
          {options.map((option) => (
            <li key={placeFilterKey(option.filter)}>
              <Link
                href={hrefFor(option.filter)}
                style={
                  {
                    "--share": `${Math.round((option.count / most) * 100)}%`,
                  } as React.CSSProperties
                }
              >
                <span>{option.label}</span>
                <span>
                  <b>{fmt.format(option.count)}</b>{" "}
                  {option.count === 1 ? "player" : "players"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {signedIn ? (
        <p className="lb-foot">
          <span>
            Not listed?{" "}
            <Link href={SETTINGS_HREF} className="nd-link">
              Add your {noun} in Settings
            </Link>
          </span>
        </p>
      ) : (
        <div className="lb-invite !mt-8">
          <div>
            <h2 className="nd-h3">Play for your {noun}</h2>
            <p>
              You join its board if your GitHub profile lists{" "}
              {scope === "college" ? "your college" : "a location"}.
            </p>
          </div>
          <Link href={signInHref(returnTo)} rel="nofollow" className="nd-btn">
            Sign in with GitHub
          </Link>
        </div>
      )}
    </section>
  );
}
