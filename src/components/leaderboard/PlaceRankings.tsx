import { Fragment, type CSSProperties, type ReactNode } from "react";
import Link from "@/components/Link";
import RowsMotion from "@/components/leaderboard/RowsMotion";
import RowsToggle from "@/components/leaderboard/RowsToggle";
import Podium from "@/components/leaderboard/podium/Podium";
import css from "@/components/leaderboard/board.module.css";
import { BoardMessage } from "@/components/leaderboard/LeaderboardPanels";
import {
  COLLAPSED_ROWS,
  collapsedOnlyClass,
  moreRowClass,
} from "@/components/leaderboard/bar";
import { face } from "@/components/leaderboard/people";
import { countryName, placeLabel } from "@/lib/places";
import {
  PLACE_MIN_PLAYERS,
  PLACE_TOP_PLAYERS,
  type PlaceFilter,
  type PlaceKind,
  type PlaceStanding,
} from "@/lib/leaderboard-places";

const fmt = new Intl.NumberFormat("en-US");

/** Places listed before the viewer's own is added after a gap. */
const SHOWN_PLACES = 50;

export const PLACE_KIND_LABELS: Record<
  PlaceKind,
  { one: string; many: string }
> = {
  country: { one: "country", many: "Countries" },
  state: { one: "state", many: "States" },
  city: { one: "city", many: "Cities" },
  college: { one: "college", many: "Colleges" },
};

/** A place's name: "India", "Gujarat", "Ahmedabad, Gujarat", "IIT Bombay". */
export function standingLabel(filter: PlaceFilter, kind: PlaceKind): string {
  if (kind === "college") return filter.college ?? "";
  if (kind === "country") return countryName(filter.country ?? "");
  if (kind === "state") {
    return filter.country === "IN"
      ? (filter.region ?? "")
      : `${filter.region}, ${countryName(filter.country ?? "")}`;
  }
  return placeLabel(filter);
}

const facesOf = (standing: PlaceStanding) =>
  standing.top.flatMap((player) => player.avatarUrl ?? []);

/** The faces of a place's counted players, best first. */
function Crowd({ standing }: { standing: PlaceStanding }) {
  return (
    <span className={css.crowd} aria-hidden="true">
      {facesOf(standing).map((src) => (
        // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, already sized by the URL
        <img key={src} src={src} alt="" width={30} height={30} loading="lazy" />
      ))}
    </span>
  );
}

export type YourPlace = {
  kind: PlaceKind;
  standing: PlaceStanding;
  of: number;
};

/**
 * The viewer's places on every other kind of ranking, each opening that kind:
 * one row inside the Your place card, so their ranks show in one spot.
 */
function YourPlaceChips({
  places,
  kind,
  hrefFor,
}: {
  places: YourPlace[];
  kind: PlaceKind;
  hrefFor: (kind: PlaceKind) => string;
}) {
  const others = places.filter((place) => place.kind !== kind);
  if (others.length === 0) return null;
  return (
    <nav aria-label="Your places" className={css.chips}>
      {others.map((place) => (
        <Link
          key={place.kind}
          href={hrefFor(place.kind)}
          title={`#${place.standing.rank} of ${fmt.format(place.of)} ${PLACE_KIND_LABELS[place.kind].many.toLowerCase()}`}
          className={`nd-line ${css.chip}`}
        >
          #{fmt.format(place.standing.rank)}{" "}
          <span>{standingLabel(place.standing.filter, place.kind)}</span>
        </Link>
      ))}
    </nav>
  );
}

/**
 * The viewer's own place: its rank, the gap to the place above, and how
 * many more of its players could count.
 */
function YourPlaceCard({
  kind,
  standings,
  mine,
  pending,
  unit,
  boardHref,
  yours,
  kindHref,
}: {
  kind: PlaceKind;
  standings: PlaceStanding[];
  mine: PlaceStanding | null;
  pending: PlaceStanding | null;
  unit: string;
  boardHref: (filter: PlaceFilter) => string;
  /** The viewer's ranked places of every kind. */
  yours: YourPlace[];
  kindHref: (kind: PlaceKind) => string;
}) {
  const noun = PLACE_KIND_LABELS[kind].one;
  const chips = (
    <YourPlaceChips places={yours} kind={kind} hrefFor={kindHref} />
  );
  if (!mine && pending) {
    const short = PLACE_MIN_PLAYERS - pending.players;
    return (
      <section aria-label={`Your ${noun}`} className={css.you}>
        <p>
          <b>{standingLabel(pending.filter, kind)}</b> joins this ranking once{" "}
          {short === 1 ? "one more player" : `${short} more players`} from there{" "}
          {short === 1 ? "adds" : "add"} it. Bring a friend.
        </p>
        <Link href={boardHref(pending.filter)} className="nd-btn">
          Open its board
        </Link>
        {chips}
      </section>
    );
  }
  if (!mine) {
    return (
      <section aria-label={`Your ${noun}`} className={css.you}>
        <p>
          Play for your {noun}: its best {PLACE_TOP_PLAYERS} players carry it up
          this board.
        </p>
        <Link
          href="/dashboard/settings#settings-leaderboard"
          className="nd-btn"
        >
          Add your {noun} in Settings
        </Link>
        {chips}
      </section>
    );
  }
  const name = standingLabel(mine.filter, kind);
  const above = standings.filter((s) => s.total > mine.total).at(-1);
  const gap = above ? above.total - mine.total + 1 : 0;
  const open = PLACE_TOP_PLAYERS - mine.top.length;
  // How far along the climb to the place above: mine / above's total.
  const progress = above
    ? Math.max(4, Math.round((mine.total / above.total) * 100))
    : 100;
  return (
    <section aria-label={`Your ${noun}`} className={css.you}>
      <div className={css.standing}>
        <div className="min-w-0">
          <h2>
            Your {noun}, <Link href={boardHref(mine.filter)}>{name}</Link>
          </h2>
          <p>
            <b>#{fmt.format(mine.rank)}</b>{" "}
            <span>of {fmt.format(standings.length)}</span>
          </p>
        </div>
      </div>
      <div className={css.climb}>
        <p>
          <b>
            {above
              ? `${fmt.format(gap)} more ${unit} from its top ${PLACE_TOP_PLAYERS} passes ${standingLabel(above.filter, kind)}.`
              : `${name} leads every ${noun}. Keep it there.`}
          </b>
        </p>
        <div
          className={css.track}
          role="img"
          aria-label={
            above
              ? `${progress}% of ${standingLabel(above.filter, kind)}'s score`
              : "In first place"
          }
          style={{ "--share": progress / 100 } as CSSProperties}
        >
          <i />
        </div>
        <p>
          <span>
            {open > 0
              ? `${mine.top.length} of ${PLACE_TOP_PLAYERS} spots filled: ${open} more ${open === 1 ? "player" : "players"} from ${name} would add to its score.`
              : `All ${PLACE_TOP_PLAYERS} spots filled by its best players.`}
          </span>
        </p>
      </div>
      {chips}
    </section>
  );
}

/** The places over the blocks: three, or none while fewer are ranked. */
const onStage = (standings: PlaceStanding[]) =>
  standings.length >= 3 ? standings.slice(0, 3) : [];

/** The top three places on the podium, each with the faces that carry it. */
export function PlaceStage({
  kind,
  standings,
  mine,
  unit,
  boardHref,
  tape,
  children,
}: {
  kind: PlaceKind;
  standings: PlaceStanding[];
  mine: PlaceStanding | null;
  unit: string;
  /** What the tape round the podium says. */
  tape: string;
  boardHref: (filter: PlaceFilter) => string;
  children?: ReactNode;
}) {
  const podium = onStage(standings);
  if (podium.length === 0) return null;
  return (
    <Podium
      label="Top three places"
      tape={tape}
      line="Bring a friend: a place scores its best five."
      places={podium.map((standing) => ({
        title: PLACE_KIND_LABELS[kind].one.replace(/^./, (c) =>
          c.toUpperCase()
        ),
        name: standingLabel(standing.filter, kind),
        href: boardHref(standing.filter),
        faces: facesOf(standing)
          .slice(0, 4)
          .map((src) => face(src, 160)),
        value: fmt.format(standing.total),
        unit,
        facts: [
          { label: "Players", value: fmt.format(standing.players) },
          ...(standing.top[0]
            ? [{ label: "Best", value: standing.top[0].username }]
            : []),
        ],
        note: standing.key === mine?.key ? "Yours" : undefined,
        rank: standing.rank,
      }))}
    >
      {children}
    </Podium>
  );
}

/**
 * Places ranked against each other: each scores the sum of its best
 * players' stat. The top three are on the podium; every row opens that
 * place's player board.
 */
export default function PlaceRankings({
  kind,
  standings,
  mine,
  pending,
  waiting,
  metric,
  signedIn,
  boardHref,
  yours,
  kindHref,
}: {
  kind: PlaceKind;
  standings: PlaceStanding[];
  /** The viewer's own place of this kind, when it is on the board. */
  mine: PlaceStanding | null;
  /** The viewer's own place when it has too few players to be ranked. */
  pending: PlaceStanding | null;
  /** Places left out for having fewer than PLACE_MIN_PLAYERS players. */
  waiting: number;
  /** The ranked stat: column heading and its unit ("points", "days"). */
  metric: { label: string; unit: string };
  signedIn: boolean;
  boardHref: (filter: PlaceFilter) => string;
  /** The viewer's ranked places of every kind. */
  yours: YourPlace[];
  kindHref: (kind: PlaceKind) => string;
}) {
  const kindLabel = PLACE_KIND_LABELS[kind];
  const podium = onStage(standings);
  const listed = standings.slice(podium.length, SHOWN_PLACES);
  const shownCount = podium.length + listed.length;
  const mineBelow =
    mine && mine.rank > 0 && standings.indexOf(mine) >= SHOWN_PLACES
      ? mine
      : null;
  const rows = mineBelow ? [...listed, mineBelow] : listed;
  // The table opens on the top COLLAPSED_ROWS places (podium included).
  const collapseAt = Math.max(0, COLLAPSED_ROWS - podium.length);
  const hiddenRows = rows.filter(
    (standing, index) => index >= collapseAt && standing !== mine
  ).length;
  const leader = standings[0]?.total || 1;
  const players = standings.reduce((sum, s) => sum + s.players, 0);

  return (
    <div className={css.places}>
      {signedIn && (
        <YourPlaceCard
          kind={kind}
          standings={standings}
          mine={mine}
          pending={pending}
          unit={metric.unit}
          boardHref={boardHref}
          yours={yours}
          kindHref={kindHref}
        />
      )}

      {standings.length === 0 ? (
        <BoardMessage title={`No ${kindLabel.many.toLowerCase()} ranked yet`}>
          A {kindLabel.one} is ranked once {PLACE_MIN_PLAYERS} of its players
          add it in Settings. Add yours and bring a friend.
        </BoardMessage>
      ) : (
        rows.length > 0 && (
          <section aria-label={`${kindLabel.many} ranked`}>
            <div aria-hidden="true" className={css.head}>
              <span>Rank</span>
              <span>{kindLabel.one.replace(/^./, (c) => c.toUpperCase())}</span>
              <span>Best {PLACE_TOP_PLAYERS}</span>
              <span>Players</span>
              <span>{metric.label}</span>
            </div>
            <RowsToggle
              hidden={hiddenRows}
              noun={kindLabel.many.toLowerCase()}
              board={`${kind} ${metric.label}`}
            >
              <RowsMotion>
                {rows.map((standing, index) => {
                  const own = standing === mine;
                  // Past the first rows: hidden until "Show more", except
                  // the viewer's own place.
                  const more = index >= collapseAt && !own;
                  const best = standing.top[0];
                  return (
                    <Fragment key={standing.key}>
                      {own && index > collapseAt && standing !== mineBelow && (
                        <li className={`${css.gap} ${collapsedOnlyClass}`}>
                          {fmt.format(index - collapseAt)} more in between
                        </li>
                      )}
                      {standing === mineBelow && (
                        <li className={css.gap}>
                          {/* Collapsed, the hidden rows count too. */}
                          <span className={collapsedOnlyClass}>
                            {fmt.format(
                              standing.rank - shownCount - 1 + hiddenRows
                            )}{" "}
                            more in between
                          </span>
                          <span className={moreRowClass}>
                            {fmt.format(standing.rank - shownCount - 1)} more in
                            between
                          </span>
                        </li>
                      )}
                      <li
                        data-who={standing.key}
                        data-rank={standing.rank}
                        className={`${css.row} ${own ? css.me : ""} ${more ? moreRowClass : ""}`}
                        style={
                          {
                            "--share": (standing.total / leader).toFixed(3),
                          } as CSSProperties
                        }
                      >
                        <span className={css.rank}>
                          {fmt.format(standing.rank)}
                        </span>
                        <div className={css.dev}>
                          {/* The whole row is the link, via the overlay. */}
                          <Link href={boardHref(standing.filter)}>
                            {standingLabel(standing.filter, kind)}
                          </Link>
                          {own && <span className={css.tag}>Yours</span>}
                          {best && (
                            <small>
                              Best: @{best.username} with{" "}
                              {fmt.format(best.value)}
                            </small>
                          )}
                        </div>
                        <Crowd standing={standing} />
                        <p className={css.stats}>
                          <span>
                            {fmt.format(standing.players)}
                            <i> players</i>
                          </span>
                        </p>
                        <span className={css.main}>
                          {fmt.format(standing.total)}
                        </span>
                      </li>
                    </Fragment>
                  );
                })}
              </RowsMotion>
            </RowsToggle>
          </section>
        )
      )}

      <p className={css.foot}>
        <span>
          {fmt.format(standings.length)}{" "}
          {standings.length === 1
            ? kindLabel.one
            : kindLabel.many.toLowerCase()}{" "}
          with {fmt.format(players)} players
          {waiting > 0 && ". "}
          {waiting > 0 && (
            <span>
              {`${fmt.format(waiting)} more with under ${PLACE_MIN_PLAYERS} players, not ranked yet`}
            </span>
          )}
        </span>
        <span>
          A {kindLabel.one} scores its best {PLACE_TOP_PLAYERS} players combined
        </span>
      </p>
    </div>
  );
}
