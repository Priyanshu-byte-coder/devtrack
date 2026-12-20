import { Fragment } from "react";
import Image from "next/image";
import Link from "@/components/Link";
import { arcadeTabClass, arcadeTabGroupClass } from "@/components/ui/arcade";
import { countryName, placeLabel } from "@/lib/places";
import {
  PLACE_KINDS,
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

/** Monogram colours for colleges, picked by name so each keeps its own. */
const CREST_COLORS = [
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#ea580c",
  "#16a34a",
  "#0891b2",
  "#ca8a04",
  "#dc2626",
];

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

const MINOR_WORDS = new Set(["of", "the", "and", "for", "&", "at", "in"]);

/**
 * Up to four letters for a college's badge: its acronym when it leads with
 * one ("IIT Bombay" → IIT), otherwise its main words' initials
 * ("Nirma University" → NU).
 */
export function collegeMonogram(name: string): string {
  const words = name.split(/\s+/).filter(Boolean);
  const lead = (words[0] ?? "").replace(/\./g, "");
  if (/^[A-Z]{2,4}$/.test(lead)) return lead;
  return words
    .filter((word) => !MINOR_WORDS.has(word.toLowerCase()))
    .map((word) => word[0]?.toUpperCase() ?? "")
    .join("")
    .slice(0, 3);
}

function crestColor(name: string): string {
  let hash = 0;
  for (const ch of name) hash = (hash * 31 + ch.charCodeAt(0)) >>> 0;
  return CREST_COLORS[hash % CREST_COLORS.length];
}

/** A place's badge: its country's flag, or a college's monogram. */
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
    const name = filter.college ?? "";
    return (
      <span
        aria-hidden="true"
        style={{ backgroundColor: crestColor(name) }}
        className={`px-frame flex shrink-0 items-center justify-center font-pixel leading-none text-white ${box} ${
          size === "lg" ? "!text-base sm:!text-lg" : "!text-[10px]"
        }`}
      >
        {collegeMonogram(name)}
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

/** Countries · States · Cities · Colleges, each with how many there are. */
export function PlaceKindTabs({
  kind,
  counts,
  hrefFor,
}: {
  kind: PlaceKind;
  counts: Record<PlaceKind, number>;
  hrefFor: (kind: PlaceKind) => string;
}) {
  return (
    <nav
      aria-label="Rank places by"
      className={`${arcadeTabGroupClass} swipe-row mb-8 max-sm:-mx-1 max-sm:w-[calc(100%+0.5rem)] max-sm:flex-nowrap max-sm:overflow-x-auto max-sm:py-1`}
    >
      {PLACE_KINDS.map((item) => (
        <Link
          key={item}
          href={hrefFor(item)}
          aria-current={item === kind ? "page" : undefined}
          className={arcadeTabClass(item === kind)}
        >
          {PLACE_KIND_LABELS[item].many}
          {counts[item] > 0 && (
            <span className="ml-1.5 opacity-60">
              {fmt.format(counts[item])}
            </span>
          )}
        </Link>
      ))}
    </nav>
  );
}

export type YourPlace = {
  kind: PlaceKind;
  standing: PlaceStanding;
  of: number;
};

/** The viewer's places and their ranks, each opening that kind's ranking. */
export function YourPlacesStrip({
  places,
  kind,
  hasPlace,
  hrefFor,
}: {
  places: YourPlace[];
  kind: PlaceKind;
  hasPlace: boolean;
  hrefFor: (kind: PlaceKind) => string;
}) {
  return (
    <section
      aria-label="Your places"
      className="px-frame mb-4 flex flex-wrap items-center gap-2 bg-[var(--card)] px-4 py-3 sm:px-6"
    >
      <span className="mr-1 font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--accent-secondary)]">
        Your places
      </span>
      {places.map((place) => {
        const active = place.kind === kind;
        return (
          <Link
            key={place.kind}
            href={hrefFor(place.kind)}
            aria-current={active ? "page" : undefined}
            title={`#${place.standing.rank} of ${fmt.format(place.of)} ${PLACE_KIND_LABELS[place.kind].many.toLowerCase()}`}
            className={`px-frame inline-flex items-baseline gap-1.5 px-2.5 py-1 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)] ${
              active
                ? "bg-[var(--accent)] text-[var(--accent-foreground)]"
                : "bg-[var(--control)] text-[var(--card-foreground)] hover:bg-[var(--control-hover)]"
            }`}
          >
            <span className="font-pixel text-xs">
              #{fmt.format(place.standing.rank)}
            </span>
            <span className="max-w-[10rem] truncate">
              {standingLabel(place.standing.filter, place.kind)}
            </span>
          </Link>
        );
      })}
      {!hasPlace && (
        <Link
          href="/dashboard/settings#settings-leaderboard"
          className="text-sm text-[var(--accent)] underline-offset-2 hover:underline"
        >
          Add your state, city and college to play for them →
        </Link>
      )}
    </section>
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
  unit,
  boardHref,
}: {
  kind: PlaceKind;
  standings: PlaceStanding[];
  mine: PlaceStanding | null;
  unit: string;
  boardHref: (filter: PlaceFilter) => string;
}) {
  const noun = PLACE_KIND_LABELS[kind].one;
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
            className="block truncate text-base font-semibold text-[var(--card-foreground)] hover:text-[var(--accent)]"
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
      className="px-frame relative mb-8 overflow-hidden bg-[radial-gradient(ellipse_at_50%_0%,#2a1f63_0%,#120c2b_55%,#07051a_100%)] px-3 pt-6 sm:px-8 sm:pt-8"
    >
      <p className="font-pixel text-[10px] uppercase tracking-[0.18em] text-[#f5b52a]">
        Hall of fame · {PLACE_KIND_LABELS[kind].many}
      </p>
      <ol className="mt-4 flex items-end gap-2 sm:gap-4">
        {podium.map((standing, index) => {
          const medal = MEDAL[index];
          const name = standingLabel(standing.filter, kind);
          const yours = standing.key === mineKey;
          return (
            <li
              key={standing.key}
              className={`flex min-w-0 flex-1 flex-col items-center ${VISUAL_ORDER[index]}`}
            >
              <span className="sr-only">{`${index + 1}${SUFFIX[index]} place: `}</span>
              <Link
                href={boardHref(standing.filter)}
                className="group flex w-full min-w-0 flex-col items-center gap-2 pb-3 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              >
                {index === 0 && (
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
                <span className="block max-w-full truncate px-1 text-sm font-semibold text-white group-hover:underline sm:text-base">
                  {name}
                </span>
                {yours && (
                  <span className="bg-[var(--accent)] px-1.5 py-0.5 font-pixel text-[10px] uppercase leading-none text-[#05070f]">
                    Yours
                  </span>
                )}
                <AvatarStack standing={standing} size={20} />
              </Link>
              <div className={`flex w-full flex-col ${BLOCK[index]}`}>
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
                    className={`font-pixel leading-none ${index === 0 ? "text-4xl sm:text-5xl" : "text-3xl sm:text-4xl"}`}
                  >
                    {index + 1}
                    <span className="align-top text-[0.4em]">
                      {SUFFIX[index]}
                    </span>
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
  metric,
  signedIn,
  boardHref,
}: {
  kind: PlaceKind;
  standings: PlaceStanding[];
  /** The viewer's own place of this kind, when it is on the board. */
  mine: PlaceStanding | null;
  /** The ranked stat: column heading and its unit ("points", "days"). */
  metric: { label: string; unit: string };
  signedIn: boolean;
  boardHref: (filter: PlaceFilter) => string;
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
  const leader = standings[0]?.total || 1;
  const players = standings.reduce((sum, s) => sum + s.players, 0);

  return (
    <>
      {signedIn && (
        <YourPlaceCard
          kind={kind}
          standings={standings}
          mine={mine}
          unit={metric.unit}
          boardHref={boardHref}
        />
      )}

      {standings.length === 0 ? (
        <section className="px-frame bg-[var(--card)] px-4 py-12 text-center">
          <p className="font-pixel text-sm uppercase text-[var(--card-foreground)]">
            No {kindLabel.many.toLowerCase()} yet
          </p>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            Players add their {kindLabel.one} in Settings, and it shows up here.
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
                <span className="hidden w-40 shrink-0 lg:block">
                  Top {PLACE_TOP_PLAYERS}
                </span>
                <span className="w-16 shrink-0 text-right">Players</span>
                <span className="w-28 shrink-0 text-right">{metric.label}</span>
              </div>
              <ul className="divide-y-2 divide-dashed divide-[var(--border)]">
                {rows.map((standing) => {
                  const yours = standing === mine;
                  const name = standingLabel(standing.filter, kind);
                  const share = Math.max(
                    2,
                    Math.round((standing.total / leader) * 100)
                  );
                  return (
                    <Fragment key={standing.key}>
                      {standing === mineBelow && (
                        <li className="px-4 py-2 text-center font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
                          · · · {fmt.format(standing.rank - shownCount - 1)}{" "}
                          more · · ·
                        </li>
                      )}
                      <li
                        className={`relative flex items-center gap-3 px-4 py-3 transition-colors hover:bg-[var(--control)] ${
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
                          <div className="flex items-center gap-1.5">
                            {/* The whole row is the link, via the overlay. */}
                            <Link
                              href={boardHref(standing.filter)}
                              className="truncate text-sm font-semibold text-[var(--card-foreground)] after:absolute after:inset-0 hover:text-[var(--accent)] focus-visible:text-[var(--accent)] focus-visible:underline focus-visible:outline-none"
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
                          <p className="mt-1 truncate text-xs text-[var(--muted-foreground)]">
                            <span className="font-semibold text-[var(--card-foreground)] sm:hidden">
                              {fmt.format(standing.total)} {metric.unit}
                              {" · "}
                            </span>
                            Best: @{standing.top[0]?.username} (
                            {fmt.format(standing.top[0]?.value ?? 0)})
                          </p>
                        </div>
                        <span className="hidden w-40 shrink-0 items-center gap-2 lg:flex">
                          <AvatarStack standing={standing} />
                          <SlotPips filled={standing.top.length} />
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
            </section>
          )}
        </>
      )}

      <p className="mt-3 flex flex-wrap justify-between gap-2 font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--muted-foreground)]">
        <span>
          {fmt.format(standings.length)} {kindLabel.many.toLowerCase()} ·{" "}
          {fmt.format(players)} players
        </span>
        <span>Score = best {PLACE_TOP_PLAYERS} players combined</span>
      </p>
    </>
  );
}
