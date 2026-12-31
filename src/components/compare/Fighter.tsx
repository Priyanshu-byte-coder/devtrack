import Link from "@/components/Link";
import FitText from "./FitText";
import type { DuelFighter, Side } from "@/lib/duel";
import { TIER_STYLE } from "@/components/gamification/tier-style";

function rankText(fighter: DuelFighter) {
  if (fighter.rank !== null)
    return `${fighter.rankEstimated ? "~" : ""}#${fighter.rank} global${fighter.rankEstimated ? " (est.)" : ""}`;
  if (!fighter.member) return "Rank locked until they join";
  return fighter.tier === null ? "Not on the board" : "Unranked";
}

/** A fighter's bar, as on a fighting game's screen: name, rounds won, rank. */
export default function Fighter({
  fighter,
  side,
  wins,
}: {
  fighter: DuelFighter;
  side: Side;
  wins: number;
}) {
  return (
    <div className="cmp-fighter" data-side={side}>
      <div className="cmp-fighter__bar">
        {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
        <img
          src={`https://avatars.githubusercontent.com/${encodeURIComponent(fighter.login)}?s=192`}
          alt=""
          width={96}
          height={96}
        />
        <Link
          href={`/u/${fighter.login.toLowerCase()}`}
          className="cmp-fighter__name"
        >
          <FitText>{`@${fighter.login}`}</FitText>
        </Link>
        <span className="cmp-fighter__wins">
          {wins}
          <span className="sr-only"> rounds won</span>
        </span>
      </div>
      <p className="cmp-fighter__meta">
        {fighter.tier && (
          <b data-tier={fighter.tier}>{TIER_STYLE[fighter.tier].label}</b>
        )}
        <span>Level {fighter.level}</span>
        <span>{rankText(fighter)}</span>
      </p>
    </div>
  );
}
