import type { CSSProperties } from "react";
import {
  Activity,
  ArrowRight,
  BarChart3,
  BrainCircuit,
  FileText,
  FolderGit2,
  GitPullRequest,
  Share2,
  Target,
  Trophy,
} from "lucide-react";
import Link from "@/components/Link";
import { BANDS } from "@/components/compare/arena/fighters";
import { renderRankBadge } from "@/lib/gamification/rank-badge";
import {
  renderCommitsBadge,
  renderStreakBadge,
} from "@/lib/gamification/stat-badge";
import { SCORE_WEIGHTS, XP_PER } from "@/lib/gamification/scoring";
import { SIGN_IN_HREF } from "../arcade/types";
import css from "./landing.module.css";

const vars = (values: Record<string, string | number>) =>
  values as CSSProperties;

const STEPS = [
  {
    label: "Start",
    title: "Sign in with GitHub",
    body: "One click. Your history is already on GitHub, so there's nothing to set up and no tracking script to install.",
  },
  {
    label: "Earn XP",
    title: "Play your normal game",
    body: `Commits earn ${XP_PER.commit} XP, pull requests ${XP_PER.pr}, reviews ${XP_PER.review}. XP never goes down, and every level takes a little more.`,
  },
  {
    label: "Climb",
    title: "Rank against the world",
    body: "Ranks update every day on global, monthly and weekly boards. Each month is a new season with a fresh race.",
  },
];

export function HowItWorks() {
  return (
    <section aria-labelledby="how-heading" className={css.block}>
      <div className={css.wrap}>
        <div className={css.intro}>
          <p className={css.kicker}>How to play</p>
          <h2 id="how-heading" className={css.heading}>
            Three steps to the board
          </h2>
          <p className={css.lead}>
            DevTrack turns the work you already do on GitHub into a game you can
            win: a streak to protect, XP to bank and a rank to defend.
          </p>
        </div>
        <ol className={css.steps}>
          {STEPS.map((step, i) => (
            <li key={step.label}>
              <span className={css.stepNo} aria-hidden="true">
                0{i + 1}
              </span>
              <p className={css.kicker}>{step.label}</p>
              <h3 className={css.title}>{step.title}</h3>
              <p>{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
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

export function Tiers() {
  return (
    <section aria-labelledby="tiers-heading" className={css.block}>
      <div className={css.wrap}>
        <div className={css.intro}>
          <p className={css.kicker}>Tiers</p>
          <h2 id="tiers-heading" className={css.heading}>
            Bronze to Legend
          </h2>
          <p className={css.lead}>
            Your DevTrack score runs from 0 to 1000. Cross a threshold and you
            move up a tier, shown on your profile, your share card and your
            README badge.
          </p>
        </div>

        <ol className={css.ladder}>
          {BANDS.map((band, i) => (
            <li key={band.key} style={vars({ "--c": band.color, "--i": i })}>
              <span className={css.step} aria-hidden="true" />
              <div>
                <b>{band.name}</b>
                <small>{band.from}+ points</small>
              </div>
            </li>
          ))}
        </ol>

        <div className={`${css.split} ${css.scoreHow}`}>
          <div>
            <h3 className={css.title}>How the score works</h3>
            <p className={css.lead}>
              Four signals, each measured two ways: progress toward a fixed
              target, so a score means the same thing on any day, and your place
              among everyone on the board, so it stays a race. Progress is
              log-scaled: the first hundred commits count for more than the next
              hundred.
            </p>
          </div>
          <dl className={css.signals}>
            {SIGNALS.map((signal) => {
              const weight = SCORE_WEIGHTS[signal.key];
              return (
                // A <dl> group may only hold <dt> and <dd>, so the meter and
                // the description are both <dd>s.
                <div key={signal.key}>
                  <dt>{signal.name}</dt>
                  <dd className={css.pct}>{Math.round(weight * 100)}%</dd>
                  <dd className={css.meterCell} aria-hidden="true">
                    {/* Full at 30%, the biggest weight. */}
                    <div
                      className={css.meter}
                      style={vars({ "--v": weight / 0.3 })}
                    />
                  </dd>
                  <dd className={css.body}>{signal.body}</dd>
                </div>
              );
            })}
          </dl>
        </div>
      </div>
    </section>
  );
}

// Sample data, rendered by the same code as the real badges.
const SAMPLE_BADGES = [
  renderRankBadge({
    state: "ranked",
    board: "all",
    rank: 1,
    total: 1000,
    tier: "legend",
    scoreV2: 942,
    level: 54,
    levelProgress: 0.62,
    movement: { kind: "up", places: 2 },
  }),
  renderStreakBadge({
    state: "ok",
    current: 42,
    longest: 90,
    lastWeek: [true, true, true, false, true, true, true],
  }),
  renderCommitsBadge({
    state: "ok",
    commits: 128,
    month: 10,
    year: 2026,
    monthProgress: 0.6,
  }),
];

// Inline SVGs share one document, so each badge's clip-path id must be unique.
const BADGES = SAMPLE_BADGES.map((svg, i) =>
  svg
    .replace('id="panel"', `id="landing-badge-${i}"`)
    .replaceAll("url(#panel)", `url(#landing-badge-${i})`)
);

const SNIPPET =
  "[![DevTrack rank](https://devtrack.live/api/badge/rank?user=YOU)](https://devtrack.live/u/you)";

export function Badges() {
  return (
    <section aria-labelledby="flex-heading" className={css.block}>
      <div className={`${css.wrap} ${css.split}`}>
        <div className={css.intro}>
          <p className={css.kicker}>Bragging rights</p>
          <h2 id="flex-heading" className={css.heading}>
            Flex it in your README
          </h2>
          <p className={css.lead}>
            Badges for your rank, streak and monthly commits. They update on
            their own, so your README always shows your current score, and each
            one links back to your profile.
          </p>
          <pre className={css.snippet}>
            <code>{SNIPPET}</code>
          </pre>
          <div className={css.introActions}>
            <a href={SIGN_IN_HREF} className={css.button}>
              Get your badges
            </a>
          </div>
        </div>
        <div className={css.badges}>
          {BADGES.map((svg, i) => (
            <div
              key={i}
              // Our own SVG, built from fixed sample data.
              dangerouslySetInnerHTML={{ __html: svg }}
            />
          ))}
        </div>
      </div>
    </section>
  );
}

const FEATURES = [
  {
    icon: Activity,
    title: "Activity & streaks",
    body: "Contribution heatmap, streaks with freezes, a consistency score and the hours you code best.",
  },
  {
    icon: GitPullRequest,
    title: "Pull requests",
    body: "Merge rate, review speed, cycle time and what your PRs are made of, week over week.",
  },
  {
    icon: FolderGit2,
    title: "Repositories",
    body: "Where your commits go, your language mix, repo health and the projects that need attention.",
  },
  {
    icon: Target,
    title: "Goals",
    body: "Weekly and monthly targets that update themselves from your GitHub activity.",
  },
  {
    icon: BrainCircuit,
    title: "Code personality",
    body: "Your developer archetype, read from commit times, streaks and PR habits.",
  },
  {
    icon: FileText,
    title: "AI resume",
    body: "An ATS-friendly resume for a target role, built from your merged PRs and real impact.",
  },
  {
    icon: Trophy,
    title: "Leaderboard",
    body: "Global, monthly and weekly boards, with tiers, levels and daily rank changes.",
  },
  {
    icon: Share2,
    title: "Public profile",
    body: "A shareable page with the stats you choose, a share card and README badges.",
  },
  {
    icon: BarChart3,
    title: "Year in Code",
    body: "Your year as a set of slides you can share: commits, streaks, languages and peak hours.",
    href: "/wrapped",
  },
];

export function Features() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className={css.block}
      style={{ scrollMarginTop: "var(--bar)" }}
    >
      <div className={css.wrap}>
        <div className={css.intro}>
          <p className={css.kicker}>Power-ups</p>
          <h2 id="features-heading" className={css.heading}>
            Everything in one dashboard
          </h2>
          <p className={css.lead}>
            Sign in and all of this is built for you from your GitHub activity,
            with no configuration. All of it is free.
          </p>
        </div>
        <ul className={css.features}>
          {FEATURES.map((item) => {
            const body = (
              <>
                <item.icon size={22} aria-hidden="true" />
                <h3 className={css.title}>
                  {item.title}
                  {item.href && <ArrowRight size={16} aria-hidden="true" />}
                </h3>
                <p>{item.body}</p>
              </>
            );
            return (
              <li key={item.title}>
                {item.href ? (
                  <Link href={item.href} className={css.feature}>
                    {body}
                  </Link>
                ) : (
                  <div className={css.feature}>{body}</div>
                )}
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
