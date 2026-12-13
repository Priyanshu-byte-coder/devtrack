import type { Tier } from "@/lib/gamification/scoring";
import {
  lockedTrophyColours,
  TROPHY_H,
  TROPHY_W,
  trophyColours,
  trophyPaths,
} from "@/lib/gamification/trophy-sprite";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import {
  evaluateHallOfFame,
  MAX_MEDALS,
  medalCount,
  type TrackResult,
} from "@/lib/gamification/achievements";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";
import HallOfFameShare from "./HallOfFameShare";

const LOGO_LIMIT = 24;

function Trophy({ tier }: { tier: Tier | null }) {
  const colours = tier
    ? trophyColours(tier)
    : lockedTrophyColours("var(--border)", "var(--control)");
  return (
    <svg
      viewBox={`0 0 ${TROPHY_W} ${TROPHY_H}`}
      width={64}
      height={72}
      shapeRendering="crispEdges"
      aria-hidden="true"
      className="mx-auto"
    >
      {trophyPaths(colours).map(({ fill, d }) => (
        <path key={fill} d={d} fill={fill} />
      ))}
    </svg>
  );
}

function formatValue(r: TrackResult): string {
  if (r.value === null) return "–";
  const n = r.value.toLocaleString("en-US");
  if (r.track.id === "rank") return `#${n}`;
  if (r.track.id === "streak") return `${n} ${r.value === 1 ? "day" : "days"}`;
  return n;
}

function nextLine(r: TrackResult): string {
  if (!r.next) return "Every tier unlocked";
  const tier = TIER_STYLE[r.next.tier].label;
  const target = r.next.target.toLocaleString("en-US");
  if (r.track.id !== "rank") return `${tier} at ${target} ${r.track.unit}`;
  return r.next.target === 1 ? `${tier} at #1` : `${tier} at top ${target}`;
}

function TrackCard({ r }: { r: TrackResult }) {
  const style = r.tier ? TIER_STYLE[r.tier] : null;
  const barFill = r.next ? TIER_STYLE[r.next.tier].fill : style?.fill;
  const pct = Math.round((r.next ? r.progress : 1) * 100);
  return (
    <li className="flex flex-col items-center border-2 border-[var(--border)] bg-[var(--control)] px-2 pb-3 pt-4 text-center">
      <Trophy tier={r.tier} />
      <span
        aria-hidden="true"
        className="mt-1 block h-1.5 w-full border-b-2 border-[var(--border)] bg-[var(--muted)]"
      />
      <span className="mt-3">
        {style ? (
          <span
            className="px-1.5 py-0.5 font-pixel text-[10px] uppercase"
            style={{ backgroundColor: style.fill, color: style.text }}
          >
            {style.label}
          </span>
        ) : (
          <span className="font-pixel text-[10px] uppercase text-[var(--muted-foreground)]">
            Locked
          </span>
        )}
      </span>
      <h3
        className="mt-2 text-xs text-[var(--muted-foreground)]"
        title={r.track.title}
      >
        {r.track.name}
        {r.track.title !== r.track.name && (
          <span className="sr-only">: {r.track.title}</span>
        )}
      </h3>
      <p className="mt-1 font-mono text-lg font-bold tabular-nums text-[var(--card-foreground)]">
        {formatValue(r)}
      </p>
      <div
        className="mt-2 h-1.5 w-full bg-[var(--border)]"
        role="progressbar"
        aria-label={`Progress to ${r.next ? TIER_STYLE[r.next.tier].label : "the top tier"}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <span
          className="block h-full"
          style={{ width: `${pct}%`, backgroundColor: barFill }}
        />
      </div>
      <p className="mt-1.5 text-[11px] leading-snug text-[var(--muted-foreground)]">
        {nextLine(r)}
      </p>
    </li>
  );
}

/**
 * DevTrack's own achievements on a public profile: a medal track per kind of
 * work, plus the 1k+ star projects the member has merged into.
 */
export default function HallOfFame({
  data,
  isOwner,
}: {
  data: HallOfFameData;
  isOwner: boolean;
}) {
  const results = evaluateHallOfFame(data.stats);
  const medals = medalCount(results);
  const shown = data.orgs.slice(0, LOGO_LIMIT);
  const headingId = `hall-of-fame-${data.login.toLowerCase()}`;

  return (
    <section
      className="px-frame mb-8 bg-[var(--card)] p-5 sm:p-6"
      aria-labelledby={headingId}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2
            id={headingId}
            className="font-pixel text-sm uppercase text-[var(--card-foreground)]"
          >
            Hall of Fame
          </h2>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {medals} of {MAX_MEDALS} trophy tiers, earned from activity DevTrack
            tracks.
          </p>
        </div>
      </div>

      <ul className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-6">
        {results.map((r) => (
          <TrackCard key={r.track.id} r={r} />
        ))}
      </ul>

      <div className="mt-6">
        <h3 className="font-pixel text-[10px] uppercase tracking-[0.08em] text-[var(--muted-foreground)]">
          Open source
        </h3>
        {data.orgs.length === 0 ? (
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            No merged pull requests into repositories with 1,000+ stars yet.
          </p>
        ) : (
          <>
            <p className="mt-2 text-sm text-[var(--card-foreground)]">
              Merged pull requests in projects with 1,000+ stars.
            </p>
            <ul className="mt-3 flex flex-wrap gap-2">
              {shown.map((org) => (
                <li
                  key={org.owner}
                  className="flex flex-col items-center gap-1"
                >
                  <a
                    href={`https://github.com/${encodeURIComponent(org.owner)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    title={`${org.owner}: ${org.mergedPrs} merged ${org.mergedPrs === 1 ? "PR" : "PRs"}`}
                    className="block border-2 border-[var(--border)] bg-[var(--control)] transition-colors hover:border-[var(--accent)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]"
                  >
                    {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
                    <img
                      src={`https://github.com/${encodeURIComponent(org.owner)}.png?size=80`}
                      alt={org.owner}
                      width={40}
                      height={40}
                      loading="lazy"
                      decoding="async"
                      className="block h-10 w-10"
                    />
                  </a>
                  <span className="font-pixel text-[10px] text-[var(--card-foreground)]">
                    {org.mergedPrs.toLocaleString("en-US")}
                    <span className="sr-only">
                      {org.mergedPrs === 1 ? " merged PR" : " merged PRs"}
                    </span>
                  </span>
                </li>
              ))}
              {data.orgs.length > shown.length && (
                <li className="flex h-11 items-center px-2 font-pixel text-[10px] text-[var(--muted-foreground)]">
                  +{data.orgs.length - shown.length} more
                </li>
              )}
            </ul>
          </>
        )}
      </div>

      {isOwner && <HallOfFameShare login={data.login} />}
    </section>
  );
}
