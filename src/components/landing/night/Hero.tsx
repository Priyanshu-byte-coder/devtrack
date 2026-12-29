import { Suspense, type CSSProperties } from "react";
import { Star } from "lucide-react";
import Link from "@/components/Link";
import wide from "@/components/compare/arena/wide.json";
import { REPO_URL, type LandingBoard } from "../arcade/types";
import HeroStage from "./HeroStage";
import SignInCta from "./SignInCta";
import css from "./landing.module.css";

/** The top of the pyramid in the still, in percent of the picture. */
const [TIP_X, TIP_Y] = wide.tops[0];

/** The board's current number one, on a flag at the top of the pyramid. */
async function TopFlag({ board }: { board: Promise<LandingBoard> }) {
  const { leaders, unavailable } = await board;
  const first = leaders[0];
  if (unavailable || !first) return null;
  const login = first.username.toLowerCase();
  return (
    <div
      className={css.flag}
      style={
        {
          "--x": (TIP_X * 100).toFixed(2),
          "--y": (TIP_Y * 100).toFixed(2),
        } as CSSProperties
      }
    >
      <Link href={`/u/${login}`} className={css.flagCard}>
        <i
          className={css.face}
          style={{
            backgroundImage: `url("https://avatars.githubusercontent.com/${encodeURIComponent(first.username)}?s=80")`,
          }}
        />
        <span>
          <b>{first.username}</b>
          <small>1st, {first.scoreV2} points</small>
        </span>
      </Link>
    </div>
  );
}

export default function Hero({ board }: { board: Promise<LandingBoard> }) {
  return (
    <HeroStage
      scene={
        <div className={css.scene}>
          <div className={css.still}>
            {/* eslint-disable-next-line @next/next/no-img-element -- a fixed still, already sized for the screen */}
            <img
              src="/assets/duel/wide.avif"
              alt=""
              width={2400}
              height={1350}
              decoding="async"
            />
            <Suspense fallback={null}>
              <TopFlag board={board} />
            </Suspense>
          </div>
        </div>
      }
      intro={
        <>
          <p className={`${css.kicker} ${css.live}`}>
            GitHub activity tracker · free forever
          </p>
          <h1 id="hero-heading">Turn your GitHub into a high score.</h1>
          <p className={css.lead}>
            Track your streak, earn XP for every commit, PR and review, and rank
            against developers worldwide. Built from your real GitHub activity,
            no setup required.
          </p>
        </>
      }
      actions={
        <>
          <SignInCta />
          <a
            href={REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className={css.textLink}
          >
            <Star size={18} aria-hidden="true" />
            Star on GitHub
          </a>
        </>
      }
    />
  );
}
