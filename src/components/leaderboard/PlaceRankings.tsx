import { Fragment } from "react";
import Image from "next/image";
import { GraduationCap } from "lucide-react";
import Link from "@/components/Link";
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

/**
 * Pixel medal shades for 1st, 2nd and 3rd, the same as the player podium's:
 * lit top, front face and the dark used for text on the face.
 */
const MEDAL = [
  { top: "#ffe68f", face: "#f5b52a", dark: "#4a2e02" },
  { top: "#f1f5fb", face: "#b6c2d4", dark: "#232b3a" },
  { top: "#f8b987", face: "#d47b3b", dark: "#3d1c06" },
];
const SUFFIX = ["st", "nd", "rd"];
// Block heights for 1st, 2nd, 3rd.
const BLOCK = ["h-28 sm:h-36", "h-20 sm:h-28", "h-16 sm:h-20"];
// In rank order for screen readers; laid out 2nd, 1st, 3rd.
const VISUAL_ORDER = ["order-2", "order-1", "order-3"];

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
  size = "md",
}: {
  filter: PlaceFilter;
  kind: PlaceKind;
  size?: "md" | "lg";
}) {
  const box =
    size === "lg"
      ? "h-14 w-14 text-3xl sm:h-16 sm:w-16 sm:text-4xl"
      : "h-9 w-9 text-xl";
  if (kind === "college") {
    return (
      <span
        aria-hidden="true"
        className={`px-frame flex shrink-0 items-center justify-center bg-[var(--control)] text-[var(--accent)] ${box}`}
      >
        <GraduationCap
          className={size === "lg" ? "h-7 w-7 sm:h-8 sm:w-8" : "h-4 w-4"}
        />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`px-frame flex shrink-0 items-center justify-center bg-[var(--control)] leading-none ${box}`}
    >
      {flagEmoji(filter.country ?? "")}
    </span>
  );
}

/** The faces of a place's counted players, best first. */
function AvatarStack({
  standing,
  size = 22,
}: {
  standing: PlaceStanding;
  size?: number;
}) {
  return (
    <span className="flex shrink-0 items-center" aria-hidden="true">
      {standing.top.map((player, index) => (
        <span
          key={player.username}
          className="relative block overflow-hidden border-2 border-[var(--card)] bg-[var(--control)]"
          style={{
            width: size,
            height: size,
            marginLeft: index === 0 ? 0 : -size / 3,
            zIndex: PLACE_TOP_PLAYERS - index,
          }}
        >
          {player.avatarUrl && (
            <Image
              src={player.avatarUrl}
              alt=""
              width={size}
              height={size}
              unoptimized
              className="h-full w-full"
            />
          )}
        </span>
      ))}
    </span>
  );
}

/** One pip per counted spot: filled ones have a player. */
function SlotPips({ filled }: { filled: number }) {
  return (
    <span
      className="flex items-center gap-[3px]"
      title={`${filled} of ${PLACE_TOP_PLAYERS} spots filled`}
    >
      {Array.from({ length: PLACE_TOP_PLAYERS }, (_, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={`block h-2 w-2 ${
            index < filled
              ? "bg-[var(--accent)]"
              : "border border-[var(--border)] bg-transparent"
          }`}
        />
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
  if (!places.some((place) => place.kind !== kind)) return null;
  return (
    <nav
      aria-label="Your places"
      className="flex min-w-0 flex-wrap gap-1.5 sm:gap-2"
    >
      {places
        .filter((place) => place.kind !== kind)
        .map((place) => {
          const active = place.kind === kind;
          return (
            <Link
              key={place.kind}
              href={hrefFor(place.kind)}
              aria-current={active ? "page" : undefined}
              title={`#${place.standing.rank} of ${fmt.format(place.of)} ${PLACE_KIND_LABELS[place.kind].many.toLowerCase()}`}
              className={`px-frame inline-flex min-w-0 max-w-full items-baseline gap-1.5 px-2 py-0.5 text-xs sm:px-2.5 sm:py-1 sm:text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
                active
                  ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                  : "bg-[var(--control)] text-[var(--card-foreground)] hover:bg-[var(--control-hover)]"
              }`}
            >
              <span className="shrink-0 font-pixel text-xs">
                #{fmt.format(place.standing.rank)}
              </span>{" "}
              <span className="min-w-0 break-words">
                {standingLabel(place.standing.filter, place.kind)}
              </span>
            </Link>
          );
        })}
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
      <section
        aria-label={`Your ${noun}`}
        className="px-frame mb-8 flex flex-wrap items-center justify-between gap-3 bg-[var(--card)] px-4 py-4 sm:px-6"
      >
        <div className="flex min-w-0 items-center gap-3">
          <Crest filter={pending.filter} kind={kind} />
          <p className="min-w-0 text-sm text-[var(--card-foreground)]">
            <span className="font-semibold">
              {standingLabel(pending.filter, kind)}
            </span>{" "}
            joins this ranking once{" "}
            {short === 1 ? "one more player" : `${short} more players`} from
            there {short === 1 ? "adds" : "add"} it. Bring a friend.
          </p>
        </div>
        <Link href={boardHref(pending.filter)} className="px-btn px-btn-sm">
          Open its board
        </Link>
        <div className="w-full empty:hidden">{chips}</div>
      </section>
    );
  }
  if (!mine) {
    return (
      <section
        aria-label={`Your ${noun}`}
        className="px-frame mb-8 flex flex-wrap items-center justify-between gap-3 bg-[var(--card)] px-4 py-4 sm:px-6"
      >
        <p className="text-sm text-[var(--muted-foreground)]">
          Play for your {noun}: its best {PLACE_TOP_PLAYERS} players carry it up
          this board.
        </p>
        <Link
          href="/dashboard/settings#settings-leaderboard"
          className="px-btn px-btn-sm"
        >
          Add your {noun} in Settings
        </Link>
        <div className="w-full empty:hidden">{chips}</div>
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
    <section
      aria-label={`Your ${noun}`}
      className="px-frame mb-8 grid gap-4 bg-[var(--card)] px-4 py-4 sm:grid-cols-[auto_1fr] sm:items-center sm:gap-6 sm:px-6"
    >
      <div className="flex items-center gap-3">
        <Crest filter={mine.filter} kind={kind} size="lg" />
        <div className="min-w-0">
          <p className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent-secondary)]">
            Your {noun}
          </p>
          <Link
            href={boardHref(mine.filter)}
            className="block break-words text-base font-semibold text-[var(--card-foreground)] hover:text-[var(--accent)]"
          >
            {name}
          </Link>
          <p className="font-pixel text-2xl leading-tight text-[var(--accent)]">
            #{fmt.format(mine.rank)}
            <span className="ml-1 text-xs text-[var(--muted-foreground)]">
              of {fmt.format(standings.length)}
            </span>
          </p>
        </div>
      </div>
      <div className="min-w-0 space-y-2">
        <p className="text-sm text-[var(--card-foreground)]">
          {above
            ? `${fmt.format(gap)} more ${unit} from its top ${PLACE_TOP_PLAYERS} passes ${standingLabel(above.filter, kind)}.`
            : `${name} leads every ${noun}. Keep it there.`}
        </p>
        <div
          className="h-3 w-full bg-[var(--control)]"
          role="img"
          aria-label={
            above
              ? `${progress}% of ${standingLabel(above.filter, kind)}'s score`
              : "In first place"
          }
        >
          <div
            className="h-full bg-[var(--accent)]"
            style={{ width: `${progress}%` }}
          />
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-[var(--muted-foreground)]">
          <SlotPips filled={mine.top.length} />
          <span>
            {open > 0
              ? `${open} open ${open === 1 ? "spot" : "spots"}: ${open} more ${open === 1 ? "player" : "players"} from ${name} would add to its score.`
              : `All ${PLACE_TOP_PLAYERS} spots filled by its best players.`}
          </span>
        </div>
        {chips}
      </div>
    </section>
  );
}

/** The top three places on a night stage, 2nd · 1st · 3rd. */
function PlacePodium({
  kind,
  podium,
  mineKey,
  unit,
  boardHref,
}: {
  kind: PlaceKind;
  podium: PlaceStanding[];
  mineKey: string | null;
  unit: string;
  boardHref: (filter: PlaceFilter) => string;
}) {
  return (
    <section
      aria-label="Top three places"
      className="px-frame relative mb-8 overflow-hidden bg-[#120c2b] px-3 pt-6 sm:px-8 sm:pt-8"
    >
      <p className="font-pixel text-[10px] uppercase tracking-[0.18em] text-[#f5b52a]">
        Hall of fame · {PLACE_KIND_LABELS[kind].many}
      </p>
      <ol className="mt-4 flex items-end gap-2 sm:gap-4">
        {podium.map((standing, index) => {
          const rank = standing.rank;
          const medal = MEDAL[rank - 1];
          const suffix = SUFFIX[rank - 1];
          const name = standingLabel(standing.filter, kind);
          const yours = standing.key === mineKey;
          return (
            <li
              key={standing.key}
              className={`flex min-w-0 flex-1 flex-col items-center ${VISUAL_ORDER[index]}`}
            >
              <Link
                href={boardHref(standing.filter)}
                aria-label={`${rank}${suffix} place, ${name}${yours ? ", yours" : ""}`}
                className="group flex w-full min-w-0 flex-col items-center gap-2 pb-3 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                {rank === 1 && (
                  <span
                    aria-hidden="true"
                    className="font-pixel text-lg leading-none text-[#ffe68f]"
                  >
                    ♛
                  </span>
                )}
                <span className="transition-transform duration-200 motion-safe:group-hover:-translate-y-1">
                  <Crest filter={standing.filter} kind={kind} size="lg" />
                </span>
                <span className="block max-w-full break-words px-1 text-sm font-semibold leading-tight text-white group-hover:underline sm:text-base">
                  {name}
                </span>
                {yours && (
                  <span className="bg-[var(--accent)] px-1.5 py-0.5 font-pixel text-[10px] uppercase leading-none text-[#05070f]">
                    Yours
                  </span>
                )}
                <AvatarStack standing={standing} size={20} />
              </Link>
              <div className={`flex w-full flex-col ${BLOCK[rank - 1]}`}>
                <div
                  aria-hidden="true"
                  className="h-3 w-full"
                  style={{ backgroundColor: medal.top }}
                />
                <div
                  className="flex w-full flex-1 flex-col items-center justify-center gap-1"
                  style={{ backgroundColor: medal.face, color: medal.dark }}
                >
                  <span
                    aria-hidden="true"
                    className={`font-pixel leading-none ${rank === 1 ? "text-4xl sm:text-5xl" : "text-3xl sm:text-4xl"}`}
                  >
                    {rank}
                    <span className="align-top text-[0.4em]">{suffix}</span>
                  </span>
                  <span className="font-pixel text-xs tabular-nums sm:text-sm">
                    {fmt.format(standing.total)}{" "}
                    <span className="opacity-70">{unit}</span>
                  </span>
                </div>
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/**
 * Places ranked against each other: each scores the sum of its best
 * players' stat. The top three stand on a podium; every row opens that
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
        <section className="px-frame bg-[var(--card)] px-4 py-12 text-center">
          <p className="font-pixel text-sm uppercase text-[var(--card-foreground)]">
            No {kindLabel.many.toLowerCase()} ranked yet
          </p>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            A {kindLabel.one} is ranked once {PLACE_MIN_PLAYERS} of its players
            add it in Settings. Add yours and bring a friend.
          </p>
        </section>
      ) : (
        <>
          {podium.length > 0 && (
            <PlacePodium
              kind={kind}
              podium={podium}
              mineKey={mine?.key ?? null}
              unit={metric.unit}
              boardHref={boardHref}
            />
          )}

          {rows.length > 0 && (
            <section
              aria-label={`${kindLabel.many} ranked`}
              className="px-frame bg-[var(--card)]"
            >
              <div
                aria-hidden="true"
                className="hidden border-b-4 border-dotted border-[var(--border)] px-4 py-3 font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] sm:flex sm:items-center sm:gap-3"
              >
                <span className="w-12 shrink-0">Rank</span>
                <span className="w-9 shrink-0" />
                <span className="min-w-0 flex-1">
                  {kindLabel.one.replace(/^./, (c) => c.toUpperCase())}
                </span>
                <span className="hidden w-32 shrink-0 lg:block">
                  Top {PLACE_TOP_PLAYERS}
                </span>
                <span className="w-16 shrink-0 text-right">Players</span>
                <span className="w-28 shrink-0 text-right">{metric.label}</span>
              </div>
              <RowsToggle
                hidden={hiddenRows}
                noun={kindLabel.many.toLowerCase()}
              >
                <ul className="divide-y-2 divide-dashed divide-[var(--border)]">
                  {rows.map((standing, index) => {
                    const yours = standing === mine;
                    // Past the first rows: hidden until "Show more", except
                    // the viewer's own place.
                    const more = index >= collapseAt && !yours;
                    const name = standingLabel(standing.filter, kind);
                    const share = Math.max(
                      2,
                      Math.round((standing.total / leader) * 100)
                    );
                    return (
                      <Fragment key={standing.key}>
                        {yours &&
                          index > collapseAt &&
                          standing !== mineBelow && (
                            <li
                              className={`px-4 py-2 text-center font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)] ${collapsedOnlyClass}`}
                            >
                              · · · {fmt.format(index - collapseAt)} more · · ·
                            </li>
                          )}
                        {standing === mineBelow && (
                          <li className="px-4 py-2 text-center font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                            {/* Collapsed, the hidden rows count too. */}
                            <span className={collapsedOnlyClass}>
                              · · ·{" "}
                              {fmt.format(
                                standing.rank - shownCount - 1 + hiddenRows
                              )}{" "}
                              more · · ·
                            </span>
                            <span className={moreRowClass}>
                              · · · {fmt.format(standing.rank - shownCount - 1)}{" "}
                              more · · ·
                            </span>
                          </li>
                        )}
                        <li
                          className={`relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--control)] ${
                            more ? moreRowClass : ""
                          } ${
                            yours
                              ? "bg-accent/10 shadow-[inset_4px_0_0_0_var(--accent)]"
                              : ""
                          }`}
                        >
                          <span className="w-9 shrink-0 font-pixel text-sm tabular-nums text-[var(--muted-foreground)] sm:w-12 sm:text-base">
                            {String(standing.rank).padStart(2, "0")}
                          </span>
                          <Crest filter={standing.filter} kind={kind} />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-1.5">
                              {/* The whole row is the link, via the overlay. */}
                              <Link
                                href={boardHref(standing.filter)}
                                className="min-w-0 break-words text-sm font-semibold text-[var(--card-foreground)] after:absolute after:inset-0 hover:text-[var(--accent)] focus-visible:text-[var(--accent)] focus-visible:underline focus-visible:outline-none"
                              >
                                {name}
                              </Link>
                              {yours && (
                                <span className="shrink-0 font-pixel text-[10px] uppercase text-[var(--accent)]">
                                  Yours
                                </span>
                              )}
                            </div>
                            <div
                              aria-hidden="true"
                              className="mt-1.5 h-1.5 w-full max-w-md bg-[var(--control)]"
                            >
                              <div
                                className="h-full bg-[var(--accent)] opacity-80"
                                style={{ width: `${share}%` }}
                              />
                            </div>
                            <p className="mt-1 break-words text-xs text-[var(--muted-foreground)]">
                              <span className="font-semibold text-[var(--card-foreground)] sm:hidden">
                                {fmt.format(standing.total)} {metric.unit}
                                {" · "}
                              </span>
                              Best: @{standing.top[0]?.username} (
                              {fmt.format(standing.top[0]?.value ?? 0)})
                            </p>
                          </div>
                          <span className="hidden w-32 shrink-0 items-center lg:flex">
                            <AvatarStack standing={standing} />
                          </span>
                          <span className="hidden w-16 shrink-0 text-right font-pixel text-sm tabular-nums text-[var(--muted-foreground)] sm:block">
                            {fmt.format(standing.players)}
                          </span>
                          <span className="hidden w-28 shrink-0 text-right font-pixel text-base tabular-nums text-[var(--card-foreground)] sm:block">
                            {fmt.format(standing.total)}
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

      <p className="mt-3 flex flex-wrap justify-between gap-2 font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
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
