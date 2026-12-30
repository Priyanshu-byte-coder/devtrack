import Link from "@/components/Link";
import { renderRankBadge } from "@/lib/gamification/rank-badge";
import {
  renderCommitsBadge,
  renderStreakBadge,
} from "@/lib/gamification/stat-badge";

// Sample data, rendered by the same code as the real badges.
const SAMPLE_BADGES = [
  {
    label: "Rank",
    svg: renderRankBadge({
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
  },
  {
    label: "Streak",
    svg: renderStreakBadge({
      state: "ok",
      current: 42,
      longest: 90,
      lastWeek: [true, true, true, false, true, true, true],
    }),
  },
  {
    label: "Commits",
    svg: renderCommitsBadge({
      state: "ok",
      commits: 128,
      month: 10,
      year: 2026,
      monthProgress: 0.6,
    }),
  },
];

// Inline SVGs share one document, so each badge's clip-path id must be unique.
const BADGES = SAMPLE_BADGES.map((badge, i) => ({
  ...badge,
  svg: badge.svg
    .replace('id="panel"', `id="landing-badge-${i}"`)
    .replaceAll("url(#panel)", `url(#landing-badge-${i})`),
}));

const SNIPPET =
  "[![DevTrack rank](https://devtrack.live/api/badge/rank?user=YOU)](https://devtrack.live/u/you)";

export function FlexBadges() {
  return (
    <section
      aria-labelledby="flex-heading"
      className="lp-flex"
      data-scene="one"
      data-line="Subtle? No. Effective? Yes."
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="flex-heading">Flex it in your README</h2>
          <p>
            Live badges for your rank, streak and monthly commits. They update
            themselves and link back to your profile.
          </p>
          <ul className="lp-badges" aria-label="Sample badges">
            {BADGES.map((badge) => (
              <li
                key={badge.label}
                // Our own SVG, built from fixed sample data.
                dangerouslySetInnerHTML={{ __html: badge.svg }}
              />
            ))}
          </ul>
          <pre>
            <code>{SNIPPET}</code>
          </pre>
        </div>
      </div>
    </section>
  );
}

/** In the order of the stage's icons (stage/pixels.ts). */
const POWER_UPS: Array<{ title: string; body: string; href?: string }> = [
  {
    title: "Activity & streaks",
    body: "Contribution heatmap, streaks with freezes, a consistency score and the hours you code best.",
  },
  {
    title: "Pull requests",
    body: "Merge rate, review speed, cycle time and what your PRs are made of, week over week.",
  },
  {
    title: "Repositories",
    body: "Where your commits go, your language mix, repo health and the projects that need attention.",
  },
  {
    title: "Goals",
    body: "Weekly and monthly targets that update themselves from your GitHub activity.",
  },
  {
    title: "Code personality",
    body: "Your developer archetype, read from commit times, streaks and PR habits.",
  },
  {
    title: "AI resume",
    body: "An ATS-friendly resume for a target role, built from your merged PRs and real impact.",
  },
  {
    title: "Leaderboard",
    body: "Global, monthly and weekly boards, with tiers, levels and daily rank changes.",
    href: "/leaderboard",
  },
  {
    title: "Public profile",
    body: "A shareable page with the stats you choose, an arcade share card and README badges.",
  },
  {
    title: "Year in Code",
    body: "Your year as a set of slides you can share: commits, streaks, languages and peak hours.",
    href: "/wrapped",
  },
];

export function PowerUps() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="lp-features"
      data-scene="icons"
      data-line="Nine power-ups. Zero paywalls. I checked."
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="features-heading">Nine free power&#8209;ups</h2>
          <ul>
            {POWER_UPS.map((item, i) => (
              // The stage opens one at a time as you scroll or point; the
              // server marks the first so one is open from the start.
              <li key={item.title} data-feature className={i ? "" : "is-on"}>
                <h3>
                  <button type="button">{item.title}</button>
                </h3>
                <p>
                  {item.body}
                  {item.href && (
                    <>
                      {" "}
                      <Link href={item.href} className="lp-plain">
                        Open {item.title}
                      </Link>
                    </>
                  )}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
