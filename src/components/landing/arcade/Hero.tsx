import HeroSignInCta from "./HeroSignInCta";
import HeroStage from "./ScoreAttack";
import { REPO_URL } from "./types";

/** Printed on the first pixel, which fills the screen (film/film.ts). */
export default function Hero() {
  return (
    <HeroStage
      heading={
        <h1 id="hero-heading">
          {/* The space keeps the words apart for screen readers. */}
          <span>This is </span>
          <span>one commit</span>
        </h1>
      }
      links={
        <div className="lp-pitch">
          <p>
            DevTrack turns the commits on your GitHub into streaks, a score and
            duels with friends. Scroll to follow this one.
          </p>
          <div className="lp-row">
            <HeroSignInCta />
            <button type="button" data-play className="lp-plain">
              Play the story
            </button>
            <a
              href={REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="lp-plain"
            >
              Star on GitHub
            </a>
          </div>
        </div>
      }
    />
  );
}
