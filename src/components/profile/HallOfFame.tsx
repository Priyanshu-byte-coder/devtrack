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
  maxMedals,
  medalCount,
  type TrackResult,
} from "@/lib/gamification/achievements";
import type { HallOfFameData } from "@/lib/gamification/hall-of-fame-types";
import HallOfFameShare from "./HallOfFameShare";

const LOGO_LIMIT = 24;

/** Better trophies are bigger ones: whole pixels only, so they stay crisp. */
const PIXEL: Record<Tier, number> = {
  bronze: 6,
  silver: 6,
  gold: 7,
  platinum: 7,
  diamond: 8,
  legend: 9,
};

function Trophy({ tier }: { tier: Tier | null }) {
  const colours = tier
    ? // Its black outline would vanish on the black page.
      { ...trophyColours(tier), O: "#2f374f" }
    : lockedTrophyColours("#1b2030", "#343b52");
  const pixel = tier ? PIXEL[tier] : 5;
  return (
    <svg
      viewBox={`0 0 ${TROPHY_W} ${TROPHY_H}`}
      width={TROPHY_W * pixel}
      height={TROPHY_H * pixel}
      shapeRendering="crispEdges"
      aria-hidden="true"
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

function Track({ r }: { r: TrackResult }) {
  const pct = Math.round((r.next ? r.progress : 1) * 100);
  return (
    <li data-tier={r.tier ?? "none"}>
      <div className="pf-shelf__stand">
        <Trophy tier={r.tier} />
      </div>
      <p className="pf-shelf__plaque">
        {r.tier ? TIER_STYLE[r.tier].label : "Locked"}
      </p>
      <p className="pf-shelf__value">{formatValue(r)}</p>
      <h3 title={r.track.title}>
        {r.track.name}
        {r.track.title !== r.track.name && (
          <span className="sr-only">: {r.track.title}</span>
        )}
      </h3>
      <div
        className="pf-meter"
        data-tier={r.next?.tier ?? r.tier ?? "none"}
        role="progressbar"
        aria-label={`Progress to ${r.next ? TIER_STYLE[r.next.tier].label : "the top tier"}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
      >
        <span style={{ width: `${pct}%` }} />
      </div>
      <p>{nextLine(r)}</p>
    </li>
  );
}

/**
 * The trophy room: one trophy per kind of work on a single long shelf, plus
 * the 1k+ star projects the member has merged into.
 */
export default function HallOfFame({
  data,
  isOwner,
  showOpenSource,
}: {
  data: HallOfFameData;
  isOwner: boolean;
  showOpenSource: boolean;
}) {
  const results = evaluateHallOfFame(data.stats);
  const shown = data.orgs.slice(0, LOGO_LIMIT);
  const headingId = `hall-of-fame-${data.login.toLowerCase()}`;

  return (
    <section className="nd-section" aria-labelledby={headingId}>
      <div className="pf-title">
        <h2 id={headingId} className="nd-h2">
          Hall of Fame
        </h2>
        <p>
          <b>{medalCount(results)}</b> of {maxMedals(results)} trophy tiers
        </p>
      </div>
      <ul className="pf-shelf">
        {results.map((r) => (
          <Track key={r.track.id} r={r} />
        ))}
      </ul>

      {showOpenSource && (
        <div className="pf-orgs">
          <h3 className="nd-h3">Open source</h3>
          {data.orgs.length === 0 ? (
            <p>
              No merged pull requests into repositories with 1,000+ stars yet.
            </p>
          ) : (
            <>
              <p>Contributed to projects with 1,000+ stars.</p>
              <ul>
                {shown.map((org) => (
                  <li key={org.owner}>
                    <a
                      href={`https://github.com/${encodeURIComponent(org.owner)}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      title={org.owner}
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
                      <img
                        src={`https://github.com/${encodeURIComponent(org.owner)}.png?size=176`}
                        alt={org.owner}
                        width={88}
                        height={88}
                        loading="lazy"
                        decoding="async"
                      />
                    </a>
                  </li>
                ))}
                {data.orgs.length > shown.length && (
                  <li>+{data.orgs.length - shown.length} more</li>
                )}
              </ul>
            </>
          )}
        </div>
      )}

      {isOwner && <HallOfFameShare login={data.login} />}
    </section>
  );
}
