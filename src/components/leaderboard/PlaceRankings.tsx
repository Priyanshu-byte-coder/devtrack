import { Fragment, type CSSProperties } from "react";
import Image from "next/image";
import { GraduationCap } from "lucide-react";
import Link from "@/components/Link";
import Towers from "@/components/city/Towers";
import city from "@/components/city/city.module.css";
import RowsToggle from "@/components/leaderboard/RowsToggle";
import {
  COLLAPSED_ROWS,
  collapsedOnlyClass,
  moreRowClass,
} from "@/components/leaderboard/bar";
import { countryName, placeLabel } from "@/lib/places";
import {
  PLACE_KINDS,
  PLACE_MIN_PLAYERS,
  PLACE_TOP_PLAYERS,
  type PlaceFilter,
  type PlaceKind,
  type PlaceStanding,
} from "@/lib/leaderboard-places";
import css from "./board.module.css";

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

/** Places shown as towers; the list goes on after them. */
const TOWERS = 10;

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

/** The flag emoji for a two-letter country code. */
export function flagEmoji(code: string): string {
  if (!/^[A-Z]{2}$/.test(code)) return "";
  return String.fromCodePoint(
    ...[...code].map((ch) => 0x1f1e6 + ch.charCodeAt(0) - 65)
  );
}

/**
 * A place's badge: its country's flag, or one cap icon for every college
 * (initials clashed: five colleges were "AU").
 */
function Crest({
  filter,
  kind,
  size,
}: {
  filter: PlaceFilter;
  kind: PlaceKind;
  size?: "lg";
}) {
  return (
    <span aria-hidden="true" className={css.crest} data-size={size}>
      {kind === "college" ? (
        <GraduationCap size={size ? 32 : 20} />
      ) : (
        flagEmoji(filter.country ?? "")
      )}
    </span>
  );
}

/** The faces of a place's counted players, best first. */
function Faces({ standing }: { standing: PlaceStanding }) {
  return (
    <span className={css.faces} aria-hidden="true">
      {standing.top.map((player) => (
        <span key={player.username}>
          {player.avatarUrl && (
            <Image
              src={player.avatarUrl}
              alt=""
              width={24}
              height={24}
              unoptimized
            />
          )}
        </span>
      ))}
    </span>
  );
}

/** One light per counted spot: lit ones have a player. */
function Spots({ filled }: { filled: number }) {
  return (
    <span
      className={css.spots}
      title={`${filled} of ${PLACE_TOP_PLAYERS} spots filled`}
    >
      {Array.from({ length: PLACE_TOP_PLAYERS }, (_, index) => (
        <i key={index} data-on={index < filled ? "" : undefined} />
      ))}
      <span className="sr-only">
        {filled} of {PLACE_TOP_PLAYERS} spots filled
      </span>
    </span>
  );
}

export type YourPlace = {
  kind: PlaceKind;
  standing: PlaceStanding;
  of: number;
};

/**
 * The viewer's places on every kind of ranking, each opening that kind: one
 * row inside the Your place card, so their ranks show in one spot.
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
    <nav aria-label="Your places" className={css.pills}>
      {others.map((place) => (
        <Link
          key={place.kind}
          href={hrefFor(place.kind)}
          title={`#${place.standing.rank} of ${fmt.format(place.of)} ${PLACE_KIND_LABELS[place.kind].many.toLowerCase()}`}
          className={css.pill}
        >
          <b>#{fmt.format(place.standing.rank)}</b>{" "}
          {standingLabel(place.standing.filter, place.kind)}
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
      <section aria-label={`Your ${noun}`} className={css.split}>
        <div className={css.yours}>
          <Crest filter={pending.filter} kind={kind} />
          <p>
            <b>{standingLabel(pending.filter, kind)}</b> joins this ranking once{" "}
            {short === 1 ? "one more player" : `${short} more players`} from
            there {short === 1 ? "adds" : "add"} it. Bring a friend.
          </p>
        </div>
        <Link href={boardHref(pending.filter)} className={city.button}>
          Open its board
        </Link>
        {chips}
      </section>
    );
  }
  if (!mine) {
    return (
      <section aria-label={`Your ${noun}`} className={css.split}>
        <p>
          Play for your {noun}: its best {PLACE_TOP_PLAYERS} players carry it up
          this board.
        </p>
        <Link
          href="/dashboard/settings#settings-leaderboard"
          className={city.button}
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
    <section aria-label={`Your ${noun}`} className={css.split}>
      <div className={css.yours}>
        <Crest filter={mine.filter} kind={kind} size="lg" />
        <div>
          <p className={css.small}>Your {noun}</p>
          <Link href={boardHref(mine.filter)} className={css.link}>
            {name}
          </Link>
          <p className={css.rank}>
            #{fmt.format(mine.rank)}{" "}
            <small>of {fmt.format(standings.length)}</small>
          </p>
        </div>
      </div>
      <div className={css.climb}>
        <p>
          {above
            ? `${fmt.format(gap)} more ${unit} from its top ${PLACE_TOP_PLAYERS} passes ${standingLabel(above.filter, kind)}.`
            : `${name} leads every ${noun}. Keep it there.`}
        </p>
        <div
          className={css.meter}
          style={{ "--v": progress / 100, "--c": "var(--p1)" } as CSSProperties}
          role="img"
          aria-label={
            above
              ? `${progress}% of ${standingLabel(above.filter, kind)}'s score`
              : "In first place"
          }
        />
        <p className={css.small}>
          <Spots filled={mine.top.length} />
          {open > 0
            ? `${open} open ${open === 1 ? "spot" : "spots"}: ${open} more ${open === 1 ? "player" : "players"} from ${name} would add to its score.`
            : `All ${PLACE_TOP_PLAYERS} spots filled by its best players.`}
        </p>
      </div>
      {chips}
    </section>
  );
}

/**
 * Places ranked against each other: each scores the sum of its best
 * players' stat. The top ten are towers; every row opens that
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
  const towers = standings.length >= 3 ? standings.slice(0, TOWERS) : [];
  const listed = standings.slice(towers.length, SHOWN_PLACES);
  const shownCount = towers.length + listed.length;
  const mineBelow =
    mine && mine.rank > 0 && standings.indexOf(mine) >= SHOWN_PLACES
      ? mine
      : null;
  const rows = mineBelow ? [...listed, mineBelow] : listed;
  // The table opens on the top COLLAPSED_ROWS places (towers included).
  const collapseAt = Math.max(0, COLLAPSED_ROWS - towers.length);
  const hiddenRows = rows.filter(
    (standing, index) => index >= collapseAt && standing !== mine
  ).length;
  const leader = standings[0]?.total || 1;
  const players = standings.reduce((sum, s) => sum + s.players, 0);

  return (
    <>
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
        <section className={css.message}>
          <h2 className={city.heading}>
            No {kindLabel.many.toLowerCase()} ranked yet
          </h2>
          <p>
            A {kindLabel.one} is ranked once {PLACE_MIN_PLAYERS} of its players
            add it in Settings. Add yours and bring a friend.
          </p>
        </section>
      ) : (
        <>
          {towers.length > 0 && (
            <section className={css.box}>
              <Towers
                title="The top ten"
                caption={kindLabel.many}
                unit={metric.unit}
                items={towers.map((standing) => ({
                  key: standing.key,
                  rank: standing.rank,
                  name: standingLabel(standing.filter, kind),
                  href: boardHref(standing.filter),
                  value: standing.total,
                  you: standing === mine,
                  tag: standing === mine ? "Yours" : undefined,
                }))}
              />
            </section>
          )}

          {rows.length > 0 && (
            <section
              aria-label={`${kindLabel.many} ranked`}
              className={css.list}
            >
              <div aria-hidden="true" className={css.head}>
                <span>Rank</span>
                <span />
                <span>
                  {kindLabel.one.replace(/^./, (c) => c.toUpperCase())}
                </span>
                <span>{metric.label}</span>
                <span className={css.extra}>Players</span>
              </div>
              <RowsToggle
                hidden={hiddenRows}
                noun={kindLabel.many.toLowerCase()}
              >
                <ul className={city.rows}>
                  {rows.map((standing, index) => {
                    const yours = standing === mine;
                    // Past the first rows: hidden until "Show more", except
                    // the viewer's own place.
                    const more = index >= collapseAt && !yours;
                    return (
                      <Fragment key={standing.key}>
                        {yours &&
                          index > collapseAt &&
                          standing !== mineBelow && (
                            <li className={`${css.gap} ${collapsedOnlyClass}`}>
                              {fmt.format(index - collapseAt)} more
                            </li>
                          )}
                        {standing === mineBelow && (
                          <li className={css.gap}>
                            {/* Collapsed, the hidden rows count too. */}
                            <span className={collapsedOnlyClass}>
                              {fmt.format(
                                standing.rank - shownCount - 1 + hiddenRows
                              )}{" "}
                              more
                            </span>
                            <span className={moreRowClass}>
                              {fmt.format(standing.rank - shownCount - 1)} more
                            </span>
                          </li>
                        )}
                        <li
                          className={`${css.row} ${more ? moreRowClass : ""}`}
                          data-you={yours ? "" : undefined}
                        >
                          <span className={css.place}>{standing.rank}</span>
                          <Crest filter={standing.filter} kind={kind} />
                          <div className={css.who}>
                            <div>
                              <Link
                                href={boardHref(standing.filter)}
                                className={css.name}
                              >
                                {standingLabel(standing.filter, kind)}
                              </Link>
                              {yours && <span className={css.tag}>Yours</span>}
                              <Faces standing={standing} />
                            </div>
                            <div
                              aria-hidden="true"
                              className={css.meter}
                              style={
                                {
                                  "--v": standing.total / leader,
                                  "--c": "var(--diamond)",
                                } as CSSProperties
                              }
                            />
                            <p className={css.facts}>
                              <span className={css.lead}>
                                {fmt.format(standing.total)} {metric.unit}
                                {" · "}
                              </span>
                              Best: @{standing.top[0]?.username} (
                              {fmt.format(standing.top[0]?.value ?? 0)})
                            </p>
                          </div>
                          <div className={css.value}>
                            <b>{fmt.format(standing.total)}</b>
                          </div>
                          <span className={`${css.level} ${css.extra}`}>
                            {fmt.format(standing.players)}
                          </span>
                        </li>
                      </Fragment>
                    );
                  })}
                </ul>
              </RowsToggle>
            </section>
          )}
        </>
      )}

      <p className={css.note}>
        <span>
          {fmt.format(standings.length)}{" "}
          {standings.length === 1
            ? kindLabel.one
            : kindLabel.many.toLowerCase()}{" "}
          · {fmt.format(players)} players
          {waiting > 0 &&
            ` · ${fmt.format(waiting)} more with under ${PLACE_MIN_PLAYERS} players, not ranked yet`}
        </span>
        <span>Score = best {PLACE_TOP_PLAYERS} players combined</span>
      </p>
    </>
  );
}
