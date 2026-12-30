import Link from "@/components/Link";
import css from "@/components/leaderboard/board.module.css";
import { BoardMessage } from "@/components/leaderboard/LeaderboardPanels";
import PlaceSwitcher from "@/components/leaderboard/PlaceSwitcher";
import { countryName, placeLabel } from "@/lib/places";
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
  const noun = SCOPE_LABELS[scope].toLowerCase();
  return (
    <div className={css.kinds}>
      <PlaceSwitcher
        caption={SCOPE_LABELS[scope]}
        label={`Switch ${noun}`}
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
}: {
  scope: Exclude<Scope, "world">;
  places: BoardPlaces;
  hrefFor: (filter: PlaceFilter) => string;
  signedIn: boolean;
}) {
  const options = scopeOptions(scope, places);
  const noun = SCOPE_LABELS[scope].toLowerCase();
  return (
    <section aria-label={`Pick a ${noun}`}>
      {options.length === 0 ? (
        <BoardMessage title={`No ${noun} boards yet`}>
          Players add their {noun} in Settings, and its board shows up here.
        </BoardMessage>
      ) : (
        <ul className={css.options}>
          {options.map((option) => (
            <li key={placeFilterKey(option.filter)}>
              <Link href={hrefFor(option.filter)}>
                <span>{option.label}</span>{" "}
                <span>
                  {fmt.format(option.count)}{" "}
                  {option.count === 1 ? "player" : "players"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {signedIn && (
        <p className={css.foot}>
          <span>
            Not listed?{" "}
            <Link
              href="/dashboard/settings#settings-leaderboard"
              className="underline underline-offset-4"
            >
              Add your {noun} in Settings
            </Link>{" "}
            to get your own board.
          </span>
        </p>
      )}
    </section>
  );
}
