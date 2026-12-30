import PixelSprite from "@/components/buddy/PixelSprite";
import HeroSignInCta from "./HeroSignInCta";
import HeroStage from "./ScoreAttack";
import { REPO_URL } from "./types";

const HEADLINE = ["Turn your", "GitHub into a", "high score"];

export default function Hero() {
  return (
    <section
      aria-labelledby="hero-heading"
      className="lp-hero"
      data-scene="dust"
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <HeroStage
            heading={
              <h1 id="hero-heading">
                {HEADLINE.map((line, i) => (
                  // The space keeps the words apart for screen readers.
                  <span key={line} style={{ animationDelay: `${i * 0.13}s` }}>
                    {line}{" "}
                  </span>
                ))}
              </h1>
            }
            pitch={
              <p>
                Streaks, XP and a world ranking, built from the commits, pull
                requests and reviews you already make.
              </p>
            }
            links={
              <div className="lp-row">
                <HeroSignInCta className="lp-plain" />
                <a
                  href={REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="lp-plain"
                >
                  Star on GitHub
                </a>
              </div>
            }
          />
        </div>
        {/* Stands in for the 3D Bit when the stage is off. */}
        <PixelSprite frame="idle" scale={18} className="lp-flat-bit" />
      </div>
    </section>
  );
}
