import SwipeDots from "@/components/ui/SwipeDots";
import { LogIn, TrendingUp, Trophy } from "lucide-react";
import { RevealGroup, RevealItem } from "@/components/motion/Reveal";
import { ScoreTower, TierBlock } from "@/components/city/Iso";
import css from "@/components/city/city.module.css";
import { TIER_STYLE } from "@/lib/gamification/tier-palette";
import {
  SCORE_WEIGHTS,
  TIER_THRESHOLDS,
  TIERS,
  XP_PER,
} from "@/lib/gamification/scoring";
import SectionHeading from "./SectionHeading";

const STEPS = [
  {
    icon: LogIn,
    label: "1P start",
    title: "Sign in with GitHub",
    body: "One click. Your history is already on GitHub, so there's nothing to set up and no tracking script to install.",
  },
  {
    icon: TrendingUp,
    label: "Earn XP",
    title: "Play your normal game",
    body: `Commits earn ${XP_PER.commit} XP, pull requests ${XP_PER.pr}, reviews ${XP_PER.review}. XP never goes down, and every level takes a little more.`,
  },
  {
    icon: Trophy,
    label: "Climb",
    title: "Rank against the world",
    body: "Ranks update every day on global, monthly and weekly boards. Each month is a new season with a fresh race.",
  },
];

export function HowToPlay() {
  return (
    <section
      aria-labelledby="how-heading"
      className="mx-auto max-w-6xl px-4 py-20 sm:px-6 lg:px-8"
    >
      <SectionHeading
        id="how-heading"
        eyebrow="How to play"
        title="Three steps to the board"
      >
        DevTrack turns the work you already do on GitHub into a game you can
        win: a streak to protect, XP to bank and a rank to defend.
      </SectionHeading>

      {/* Phones swipe through the steps; wider screens see all three. */}
      <RevealGroup
        as="ol"
        id="how-steps"
        className="swipe-row -mx-4 mt-12 flex snap-x snap-mandatory gap-4 overflow-x-auto px-4 py-2 md:mx-0 md:grid md:grid-cols-3 md:gap-6 md:overflow-visible md:px-0 md:py-0"
        stagger={0.1}
      >
        {STEPS.map((step, i) => (
          <RevealItem
            as="li"
            key={step.label}
            className="px-frame w-[80%] shrink-0 snap-center bg-[var(--card)] p-6 md:w-auto"
          >
            <div className="flex items-center justify-between">
              <span className="font-pixel text-xs uppercase tracking-[0.16em] text-[var(--accent)]">
                {step.label}
              </span>
              <span
                className="font-pixel text-3xl text-[var(--border)]"
                aria-hidden="true"
              >
                0{i + 1}
              </span>
            </div>
            <step.icon
              className="mt-6 h-8 w-8 text-[var(--accent)]"
              aria-hidden="true"
            />
            <h3 className="mt-4 text-lg font-semibold text-[var(--card-foreground)]">
              {step.title}
            </h3>
            <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
              {step.body}
            </p>
          </RevealItem>
        ))}
      </RevealGroup>
      <SwipeDots targetId="how-steps" count={STEPS.length} label="Steps" />
    </section>
  );
}

const SIGNALS: Array<{
  key: keyof typeof SCORE_WEIGHTS;
  name: string;
  body: string;
}> = [
  {
    key: "consistency",
    name: "Consistency",
    body: "Days you contributed, plus your current streak.",
  },
  {
    key: "impact",
    name: "Impact",
    body: "Pull requests, with code reviews counting half.",
  },
  { key: "volume", name: "Volume", body: "Commits." },
  {
    key: "breadth",
    name: "Breadth",
    body: "Repositories you contributed to.",
  },
];

/** How the score is built, as a tower; then the tiers, as blocks of one. */
export function TierLadder() {
  // Smallest part at the bottom, like the list beside it read upwards.
  const parts = SIGNALS.map((signal) => SCORE_WEIGHTS[signal.key]).reverse();
  return (
    <>
      <section aria-labelledby="score-heading" className={css.tinted}>
        <div className={`${css.page} ${css.built}`}>
          <div>
            <h2 id="score-heading" className={css.heading}>
              How a score is built
            </h2>
            <p>
              Four parts, stacked to 1000. The thicker the floor, the more it
              counts. The first hundred commits count for more than the next
              hundred.
            </p>
            <p>
              Each part is measured against a fixed target and against everyone
              on the board, so it stays a race.
            </p>
          </div>
          <ScoreTower parts={parts} />
          <dl>
            {SIGNALS.map((signal) => (
              <div key={signal.key}>
                <dt>{signal.name}</dt>
                <dd>{Math.round(SCORE_WEIGHTS[signal.key] * 100)}%</dd>
                <dd>{signal.body}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>
      <section aria-labelledby="tiers-heading" className={css.page}>
        <h2 id="tiers-heading" className={css.heading}>
          Six tiers
        </h2>
        <p className={css.lead}>
          The higher you score, the taller your neighbourhood. Your tier shows
          on your profile, your share card and your README badge.
        </p>
        <ol className={css.tiers}>
          {TIERS.map((tier, i) => (
            <li key={tier}>
              <TierBlock tier={i} />
              <div>
                <b>{TIER_STYLE[tier].label}</b>
                {i === 0 ? "From 0" : `${TIER_THRESHOLDS[tier]} and up`}
              </div>
            </li>
          ))}
        </ol>
      </section>
    </>
  );
}
