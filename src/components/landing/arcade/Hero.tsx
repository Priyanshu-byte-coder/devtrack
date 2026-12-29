import { Suspense } from "react";
import { Star } from "lucide-react";
import City from "@/components/city/City";
import Sky from "@/components/city/Hero";
import Towers from "@/components/city/Towers";
import css from "@/components/city/city.module.css";
import Link from "@/components/Link";
import HeroSignInCta from "./HeroSignInCta";
import { REPO_URL, type LandingBoard } from "./types";

const fmt = new Intl.NumberFormat("en-US");

async function LiveCity({ board }: { board: Promise<LandingBoard> }) {
  const { buildings, playerCount, unavailable } = await board;
  if (buildings.length === 0)
    return unavailable ? (
      // data-github-busy: the page cache keeps a page without its city for
      // two minutes instead of its usual lifetime.
      <p data-github-busy="" className={css.answer}>
        <b>The city is being drawn.</b>
        <Link href="/leaderboard" className={css.underline}>
          See the full board
        </Link>
      </p>
    ) : null;
  return (
    <City
      buildings={buildings}
      total={playerCount}
      estimate
      label={`${fmt.format(playerCount)} developers as a city. The higher the DevTrack score, the taller the building and the closer to the middle.`}
      note={{
        title: `${fmt.format(playerCount)} ${playerCount === 1 ? "developer lives" : "developers live"} here.`,
        text: "One building each. The higher the score, the taller it is.",
      }}
    />
  );
}

async function LiveTopTen({ board }: { board: Promise<LandingBoard> }) {
  const { leaders, playerCount } = await board;
  if (leaders.length === 0) return null;
  return (
    <div className={css.page}>
      <Towers
        title="The top ten"
        caption={
          <>
            DevTrack score, all time.{" "}
            <Link href="/leaderboard" className={css.underline}>
              See all {fmt.format(playerCount)}
            </Link>
          </>
        }
        unit="points"
        items={leaders.map(({ username, scoreV2 }) => ({
          key: username,
          name: `@${username}`,
          href: `/u/${username.toLowerCase()}`,
          value: Math.round(scoreV2),
        }))}
      />
    </div>
  );
}

/**
 * Every ranked developer as a building. The live board arrives as a promise,
 * so the words show at once and the city goes up when it's ready.
 */
export default function Hero({ board }: { board: Promise<LandingBoard> }) {
  return (
    <>
      <Sky>
        <header>
          <h1 className={css.display}>Where would you rank?</h1>
        </header>
        <Suspense fallback={<div className={css.canvas} />}>
          <LiveCity board={board} />
        </Suspense>
        <div className={css.actions}>
          <HeroSignInCta />
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="px-btn px-btn-ghost"
          >
            <Star className="h-4 w-4" aria-hidden="true" />
            Star on GitHub
          </a>
        </div>
      </Sky>
      <Suspense fallback={null}>
        <LiveTopTen board={board} />
      </Suspense>
    </>
  );
}
