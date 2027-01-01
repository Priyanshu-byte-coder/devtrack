import type { CSSProperties, ReactNode } from "react";
import PageHero from "@/components/nd/PageHero";
import { levelFromXp } from "@/lib/gamification/scoring";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type { Tier } from "@/lib/gamification/scoring";
import type { ActiveDay } from "./days";
import YearWheel from "./YearWheel";

export interface PlayerStat {
  label: string;
  value: ReactNode;
  /** Beside the label, e.g. rank movement. */
  note?: ReactNode;
}

/** Counts each XP bar in blocks rather than pixels. */
const XP_BLOCKS = 20;

function Level({ xp }: { xp: number }) {
  const { level, current, needed, fraction } = levelFromXp(xp);
  const filled = Math.round(fraction * XP_BLOCKS);
  return (
    <div className="pf-level">
      <p>
        <b>Level {level}</b> {xp.toLocaleString("en-US")} XP
      </p>
      <div
        role="progressbar"
        aria-label={`Level ${level} progress`}
        aria-valuemin={0}
        aria-valuemax={needed}
        aria-valuenow={current}
        aria-valuetext={`${current} of ${needed} XP to level ${level + 1}`}
        className="pf-blocks"
      >
        {Array.from({ length: XP_BLOCKS }, (_, i) => (
          <i key={i} data-on={i < filled || undefined} />
        ))}
      </div>
    </div>
  );
}

/**
 * The top of a profile, member or guest: the name, the tier, three giant
 * numbers and what you can do, next to the developer's own wheel.
 */
export default function PlayerCard({
  login,
  status,
  name,
  bio,
  tier,
  xp,
  stats,
  days,
  unit,
  chips,
  actions,
}: {
  login: string;
  /** What kind of player this is, e.g. "Not on DevTrack yet". */
  status: string;
  name?: string | null;
  bio?: string | null;
  tier: Tier | null;
  xp: number | null;
  stats: PlayerStat[];
  days: ActiveDay[];
  unit: string;
  /** Links and facts: GitHub, gists, member since. */
  chips: ReactNode;
  actions: ReactNode;
}) {
  return (
    <PageHero
      className="pf-hero"
      stage={<YearWheel days={days} tier={tier} unit={unit} />}
      title={
        <span
          className="pf-name"
          style={{ "--chars": login.length + 1 } as CSSProperties}
        >
          @{login}
        </span>
      }
    >
      <div className="pf-id">
        {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
        <img
          src={`https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=224`}
          alt={`${login}'s GitHub avatar`}
          width={112}
          height={112}
        />
        <div>
          <p className="pf-tier">
            {tier && <b>{TIER_STYLE[tier].label}</b>}
            <span>{status}</span>
          </p>
          {xp !== null && <Level xp={xp} />}
        </div>
      </div>

      <dl className="pf-stats">
        {stats.map((stat) => (
          <div key={stat.label}>
            <dt>
              {stat.label} {stat.note}
            </dt>
            <dd>{stat.value}</dd>
          </div>
        ))}
      </dl>

      {(name || bio) && (
        <p className="pf-bio">
          {name && <b>{name}</b>} {bio}
        </p>
      )}
      <div className="nd-row">{actions}</div>
      <div className="nd-row pf-chips">{chips}</div>
    </PageHero>
  );
}
