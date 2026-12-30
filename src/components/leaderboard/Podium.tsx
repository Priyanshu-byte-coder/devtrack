import PixelSprite from "@/components/buddy/PixelSprite";
import { frameToPaths } from "@/components/buddy/sprites";
import Link from "@/components/Link";
import { TROPHY } from "@/components/landing/arcade/stage/pixels";
import Slab from "@/components/leaderboard/Slab";
import Stats, { type Stat } from "@/components/leaderboard/Stats";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import type { Tier } from "@/lib/gamification/scoring";
import { signInHref } from "@/lib/sign-in-href";

export interface PodiumPlace {
  username: string;
  avatarUrl: string;
  profileUrl: string;
  value: string;
  valueLabel: string;
  /** What makes up the score. */
  stats: Stat[];
  tier?: Tier;
  isYou: boolean;
  isFollowed?: boolean;
}

const TROPHY_PATHS = frameToPaths(TROPHY, {
  "#": "#ffbe2e",
  o: "#fff3b8",
  b: "#8a5a2b",
  s: "#f1f4ff",
});

/**
 * The top three as the last steps of the climb, each slab wider than the one
 * above it. Signed out, there is one more step: an empty one.
 */
export default function Podium({
  places,
  caption,
  invite,
}: {
  places: PodiumPlace[];
  /** What is ranked: "Overall · all time". */
  caption: string;
  /**
   * Signed-out visitors are asked in; `place` names the open board and
   * `returnTo` is its address, to come back to.
   */
  invite?: { place?: string; returnTo: string };
}) {
  return (
    <section aria-label="Top three" className="lb-podium">
      <header className="lb-title">
        <h2 className="nd-h2">Hall of fame</h2>
        <p>{caption}</p>
      </header>
      <div className="lb-slabs">
        <svg
          viewBox="0 0 13 14"
          shapeRendering="crispEdges"
          aria-hidden="true"
          className="lb-trophy"
        >
          {TROPHY_PATHS.map((path) => (
            <path key={path.color} d={path.d} fill={path.color} />
          ))}
        </svg>
        <PixelSprite frame="jump" scale={6} flip className="lb-fan" />
        <ol>
          {places.map((place, index) => (
            <Slab
              key={place.username}
              rank={index + 1}
              name={`@${place.username}`}
              href={place.profileUrl}
              media={
                // eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, already sized by the URL
                <img src={place.avatarUrl} alt="" width={144} height={144} />
              }
              tag={
                place.isYou ? "You" : place.isFollowed ? "Following" : undefined
              }
              meta={
                <>
                  {place.tier && <b>{TIER_STYLE[place.tier].label}</b>}
                  <Stats stats={place.stats} />
                </>
              }
              score={place.value}
              unit={place.valueLabel}
              tier={place.tier}
            />
          ))}
        </ol>
      </div>
      {invite && (
        <div className="lb-invite">
          <span aria-hidden="true" className="lb-slab__num">
            ?
          </span>
          <div>
            <h3 className="nd-h3">Could this be you?</h3>
            <p>
              Sign in with GitHub to see where you&apos;d land
              {invite.place ? ` in ${invite.place}` : ""}.
            </p>
          </div>
          <Link
            href={signInHref(invite.returnTo)}
            rel="nofollow"
            className="nd-btn"
          >
            Sign in with GitHub
          </Link>
        </div>
      )}
    </section>
  );
}
