import { Fragment } from "react";
import Image from "next/image";
import { GraduationCap } from "lucide-react";
import Link from "@/components/Link";
import { Notice } from "@/components/leaderboard/LeaderboardPanels";
import RowsToggle from "@/components/leaderboard/RowsToggle";
import Slab from "@/components/leaderboard/Slab";
import {
  COLLAPSED_ROWS,
  collapsedOnlyClass,
  moreRowClass,
} from "@/components/leaderboard/bar";
import { countryName, placeLabel } from "@/lib/places";
import { signInHref } from "@/lib/sign-in-href";
import {
  PLACE_KINDS,
  PLACE_MIN_PLAYERS,
  PLACE_TOP_PLAYERS,
  type PlaceFilter,
  type PlaceKind,
  type PlaceStanding,
} from "@/lib/leaderboard-places";

const fmt = new Intl.NumberFormat("en-US");
const SETTINGS_HREF = "/dashboard/settings#settings-leaderboard";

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
function Crest({ filter, kind }: { filter: PlaceFilter; kind: PlaceKind }) {
  return (
    <span aria-hidden="true" className="lb-crest">
      {kind === "college" ? <GraduationCap /> : flagEmoji(filter.country ?? "")}
    </span>
  );
}

/** The faces of a place's counted players, best first, then the open spots. */
function Team({ standing }: { standing: PlaceStanding }) {
  const open = PLACE_TOP_PLAYERS - standing.top.length;
  return (
    <span
      className="lb-team"
      role="img"
      aria-label={`${standing.top.length} of ${PLACE_TOP_PLAYERS} spots filled`}
      title={`${standing.top.length} of ${PLACE_TOP_PLAYERS} spots filled`}
    >
      {standing.top.map((player) => (
        <span key={player.username}>
          {player.avatarUrl && (
            <Image
              src={player.avatarUrl}
              alt=""
              width={36}
              height={36}
              unoptimized
            />
          )}
        </span>
      ))}
      {Array.from({ length: open }, (_, i) => (
        <span key={i} data-open />
      ))}
    </span>
  );
}

export type YourPlace = {
  kind: PlaceKind;
  standing: PlaceStanding;
  of: number;
};

/** The viewer's places on the other kinds of ranking, each opening that kind. */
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
    <nav aria-label="Your places" className="lb-chips">
      {others.map((place) => (
        <Link
          key={place.kind}
          href={hrefFor(place.kind)}
          title={`#${place.standing.rank} of ${fmt.format(place.of)} ${PLACE_KIND_LABELS[place.kind].many.toLowerCase()}`}
          data-board={place.kind}
          className="nd-line nd-chip"
        >
          <b>#{fmt.format(place.standing.rank)}</b>{" "}
          {standingLabel(place.standing.filter, place.kind)}
        </Link>
      ))}
    </nav>
  );
}

/** For signed-out visitors: signing in puts them on their place's team. */
function JoinPlaceCard({
  kind,
  returnTo,
}: {
  kind: PlaceKind;
  returnTo: string;
}) {
  const noun = PLACE_KIND_LABELS[kind].one;
  return (
    <div className="lb-you__slab">
      <div className="lb-you__copy">
        <h2 className="nd-h3">Play for your {noun}</h2>
        <p>
          Its best {PLACE_TOP_PLAYERS} players carry it up this board. You join
          its team if your GitHub profile lists{" "}
          {kind === "college" ? "your college" : "a location"}.
        </p>
      </div>
      <Link href={signInHref(returnTo)} rel="nofollow" className="nd-btn">
        Sign in with GitHub
      </Link>
    </div>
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
}: {
  kind: PlaceKind;
  standings: PlaceStanding[];
  mine: PlaceStanding | null;
  pending: PlaceStanding | null;
  unit: string;
  boardHref: (filter: PlaceFilter) => string;
}) {
  const noun = PLACE_KIND_LABELS[kind].one;
  if (!mine && pending) {
    const short = PLACE_MIN_PLAYERS - pending.players;
    return (
      <div className="lb-you__slab">
        <div className="lb-you__copy">
          <p>
            <b>{standingLabel(pending.filter, kind)}</b> joins this ranking once{" "}
            {short === 1 ? "one more player" : `${short} more players`} from
            there {short === 1 ? "adds" : "add"} it. Bring a friend.
          </p>
        </div>
        <Link href={boardHref(pending.filter)} className="nd-btn nd-btn-alt">
          Open its board
        </Link>
      </div>
    );
  }
  if (!mine) {
    return (
      <div className="lb-you__slab">
        <div className="lb-you__copy">
          <h2 className="nd-h3">Play for your {noun}</h2>
          <p>Its best {PLACE_TOP_PLAYERS} players carry it up this board.</p>
        </div>
        <Link href={SETTINGS_HREF} className="nd-btn">
          Add your {noun} in Settings
        </Link>
      </div>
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
    <div className="lb-you__slab">
      <div className="lb-you__copy">
        <h2 className="nd-h3">
          Your {noun} ·{" "}
          <Link href={boardHref(mine.filter)} className="nd-link">
            {name}
          </Link>
        </h2>
        <p>
          <b className="lb-you__rank">#{fmt.format(mine.rank)}</b> of{" "}
          {fmt.format(standings.length)}
        </p>
      </div>
      <div className="lb-climb">
        <div
          className="lb-bar"
          role="img"
          aria-label={
            above
              ? `${progress}% of ${standingLabel(above.filter, kind)}'s score`
              : "In first place"
          }
        >
          <span style={{ width: `${progress}%` }} />
        </div>
        <p>
          {above
            ? `${fmt.format(gap)} more ${unit} from its top ${PLACE_TOP_PLAYERS} passes ${standingLabel(above.filter, kind)}.`
            : `${name} leads every ${noun}. Keep it there.`}
        </p>
        <p className="lb-climb__team">
          <Team standing={mine} />
          {open > 0
            ? `${open} open ${open === 1 ? "spot" : "spots"} on the team`
            : "The team is full"}
        </p>
      </div>
    </div>
  );
}

/**
 * Places ranked against each other: each scores the sum of its best
 * players' stat. The top three are slabs; every row opens that place's
 * player board.
 */
export default function PlaceRankings({
  kind,
  standings,
  mine,
  pending,
  waiting,
  unit,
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
  /** What the totals count: "points", "days". */
  unit: string;
  signedIn: boolean;
  boardHref: (filter: PlaceFilter) => string;
  /** The viewer's ranked places of every kind. */
  yours: YourPlace[];
  kindHref: (kind: PlaceKind) => string;
}) {
  const kindLabel = PLACE_KIND_LABELS[kind];
  const podium = standings.length >= 3 ? standings.slice(0, 3) : [];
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
    <div data-board={kind}>
      <section aria-label={`Your ${kindLabel.one}`} className="lb-you">
        {signedIn ? (
          <>
            <YourPlaceCard
              kind={kind}
              standings={standings}
              mine={mine}
              pending={pending}
              unit={unit}
              boardHref={boardHref}
            />
            <YourPlaceChips places={yours} kind={kind} hrefFor={kindHref} />
          </>
        ) : (
          <JoinPlaceCard kind={kind} returnTo={kindHref(kind)} />
        )}
      </section>

      {standings.length === 0 && (
        <Notice title={`No ${kindLabel.many.toLowerCase()} ranked yet`}>
          A {kindLabel.one} is ranked once {PLACE_MIN_PLAYERS} of its players
          add it in{" "}
          <Link
            href={signedIn ? SETTINGS_HREF : signInHref(SETTINGS_HREF)}
            className="nd-link"
          >
            Settings
          </Link>
          . Add yours and bring a friend.
        </Notice>
      )}

      {podium.length > 0 && (
        <section aria-label="Top three places" className="lb-podium">
          <header className="lb-title">
            <h2 className="nd-h2">Hall of fame</h2>
            <p>Best {PLACE_TOP_PLAYERS} players combined</p>
          </header>
          <div className="lb-slabs">
            <ol>
              {podium.map((standing) => (
                <Slab
                  key={standing.key}
                  rank={standing.rank}
                  name={standingLabel(standing.filter, kind)}
                  href={boardHref(standing.filter)}
                  media={<Crest filter={standing.filter} kind={kind} />}
                  tag={standing.key === mine?.key ? "Yours" : undefined}
                  meta={
                    <>
                      <Team standing={standing} />
                      {fmt.format(standing.players)} players
                    </>
                  }
                  score={fmt.format(standing.total)}
                  unit={unit}
                />
              ))}
            </ol>
          </div>
        </section>
      )}

      {rows.length > 0 && (
        <section aria-label={`${kindLabel.many} ranked`}>
          <RowsToggle hidden={hiddenRows} noun={kindLabel.many.toLowerCase()}>
            <ul className="lb-rows">
              {rows.map((standing, index) => {
                const yours = standing === mine;
                // Past the first rows: hidden until "Show more", except
                // the viewer's own place.
                const more = index >= collapseAt && !yours;
                const share = Math.max(
                  2,
                  Math.round((standing.total / leader) * 100)
                );
                const best = standing.top[0];
                return (
                  <Fragment key={standing.key}>
                    {yours && index > collapseAt && standing !== mineBelow && (
                      <li className={`lb-gap ${collapsedOnlyClass}`}>
                        {fmt.format(index - collapseAt)} more
                      </li>
                    )}
                    {standing === mineBelow && (
                      <li className="lb-gap">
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
                      className={`lb-row lb-row--place ${more ? moreRowClass : ""}`}
                      data-you={yours || undefined}
                    >
                      <span className="lb-rank">
                        {fmt.format(standing.rank)}
                      </span>
                      <Crest filter={standing.filter} kind={kind} />
                      <div className="lb-who">
                        <Link
                          href={boardHref(standing.filter)}
                          className="lb-cover"
                        >
                          {standingLabel(standing.filter, kind)}
                        </Link>
                        {yours && <span className="lb-tag">Yours</span>}
                        <span aria-hidden="true" className="lb-bar">
                          <span style={{ width: `${share}%` }} />
                        </span>
                      </div>
                      <p className="lb-best">
                        {fmt.format(standing.players)} players, best @
                        {best?.username} ({fmt.format(best?.value ?? 0)})
                      </p>
                      <Team standing={standing} />
                      <p className="lb-score">
                        <b>{fmt.format(standing.total)}</b> {unit}
                      </p>
                    </li>
                  </Fragment>
                );
              })}
            </ul>
          </RowsToggle>
        </section>
      )}

      <p className="lb-foot">
        <span>
          {fmt.format(standings.length)}{" "}
          {standings.length === 1
            ? kindLabel.one
            : kindLabel.many.toLowerCase()}{" "}
          · {fmt.format(players)} players
          {waiting > 0 &&
            ` · ${fmt.format(waiting)} more with under ${PLACE_MIN_PLAYERS} players, not ranked yet`}
        </span>
        {podium.length === 0 && (
          <span>Best {PLACE_TOP_PLAYERS} players combined</span>
        )}
      </p>
    </div>
  );
}
