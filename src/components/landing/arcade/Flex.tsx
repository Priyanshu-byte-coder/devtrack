import type { CSSProperties } from "react";
import { frameToPaths } from "@/components/buddy/sprites";
import Link from "@/components/Link";
import { renderRankBadge } from "@/lib/gamification/rank-badge";
import {
  renderCommitsBadge,
  renderStreakBadge,
} from "@/lib/gamification/stat-badge";
import { ICONS } from "./stage/pixels";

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

export function FlexBadges() {
  return (
    <section
      aria-labelledby="flex-heading"
      className="lp-section lp-tape lp-flex"
    >
      <h2 id="flex-heading">Flex it in your README</h2>
      <ul className="lp-badges" aria-label="Sample badges">
        {BADGES.map((badge) => (
          <li
            key={badge.label}
            // Our own SVG, built from fixed sample data.
            dangerouslySetInnerHTML={{ __html: badge.svg }}
          />
        ))}
      </ul>
    </section>
  );
}

/** In the order of their icons (stage/pixels.ts). */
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

function Icon({ pal, px }: (typeof ICONS)[number]) {
  return (
    <svg
      viewBox={`0 0 ${px[0].length} ${px.length}`}
      shapeRendering="crispEdges"
      aria-hidden="true"
      focusable="false"
    >
      {frameToPaths(px, pal).map((path) => (
        <path key={path.color} d={path.d} fill={path.color} />
      ))}
    </svg>
  );
}

export function PowerUps() {
  return (
    <section
      id="features"
      aria-labelledby="features-heading"
      className="lp-section lp-features"
    >
      <h2 id="features-heading">Nine free power&#8209;ups</h2>
      <ul>
        {POWER_UPS.map((item, i) => (
          <li
            key={item.title}
            style={{ "--c": ICONS[i].pal["#"] } as CSSProperties}
          >
            <Icon {...ICONS[i]} />
            <h3>{item.title}</h3>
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
    </section>
  );
}
