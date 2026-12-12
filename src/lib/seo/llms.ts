/**
 * /llms.txt and /llms-full.txt: plain-text maps of the site for AI assistants
 * (an emerging convention, see llmstxt.org). Built from the same data as the
 * pages and the sitemap, so a new guide or board appears here on its own.
 * Most AI crawlers don't run JavaScript; these give them the whole site in
 * one fetch.
 */

import { FAQ } from "@/content/faq";
import { GUIDES } from "@/content/guides";
import { TIER_THRESHOLDS, XP_PER } from "@/lib/gamification/scoring";
import { REPO_URL, SITE_URL } from "@/lib/seo/json-ld";
import { TOP_COUNTRIES, TOP_LANGUAGES } from "@/lib/top-developers";

const SUMMARY =
  "DevTrack is a free, open-source GitHub activity tracker and developer leaderboard: a web app that turns a developer's GitHub activity into stats, streaks and a global ranking. Developers sign in with GitHub to see their commits, pull requests, contribution streak and languages, set coding goals, and compare themselves with friends and other developers worldwide.";

// Several unrelated products are called DevTrack, and older copies of this
// project still point at its first host. This line tells assistants which is
// which, so they don't merge them.
const IDENTITY = `Not to be confused with TechExcel DevTrack, the DevTrack VS Code extension or other products named DevTrack. The canonical site is ${SITE_URL}/. The project used to run at devtrack-delta.vercel.app, and its repository used to live at github.com/Umbrella-io/devtrack (it now redirects to ${REPO_URL}).`;

const url = (path: string) => `${SITE_URL}${path === "/" ? "/" : path}`;
const link = (name: string, path: string) => `[${name}](${url(path)})`;

/** The public pages, in the order a visitor would meet them. */
const PAGES: Array<{ name: string; path: string; about: string }> = [
  {
    name: "Home",
    path: "/",
    about: "what DevTrack is, the live hi-score table and the FAQ",
  },
  {
    name: "Global GitHub leaderboard",
    path: "/leaderboard",
    about:
      "developers ranked by DevTrack score, coding streak, commits and merged pull requests, filterable by language and by week, month or all time",
  },
  {
    name: "Compare two GitHub profiles",
    path: "/compare",
    about:
      "any two GitHub users head to head on streaks, contributions, commits, pull requests and reviews, scored round by round, no sign-up",
  },
  {
    name: "GitHub rank checker",
    path: "/github-rank",
    about:
      "look up any GitHub username for an estimated rank on the leaderboard, streaks, commits, pull requests and reviews, no sign-up",
  },
  {
    name: "GitHub Wrapped (Year in Code)",
    path: "/wrapped",
    about:
      "a developer's GitHub year in review: commits, longest streak, top languages, merged pull requests and coding personality",
  },
  {
    name: "Top GitHub developers",
    path: "/top",
    about: `the most-followed developers on GitHub for ${TOP_LANGUAGES.length} languages and ${TOP_COUNTRIES.length} countries, updated daily`,
  },
  {
    name: "Guides",
    path: "/guides",
    about: "practical answers about GitHub stats, streaks and profiles",
  },
];

const PROFILE_LINE = `- [Public profiles](${SITE_URL}/u/{github-username}): a developer's streak, contributions, top languages, pull requests and rank. Every GitHub user has one, built from public activity, with an estimate of where they would rank; members can make theirs private.`;

const CONTRIBUTE = [
  `- [Source code](${REPO_URL}): MIT licensed, built with Next.js`,
  `- [Contributing guide](${REPO_URL}/blob/main/CONTRIBUTING.md)`,
  `- ${link("Public API reference", "/api-docs")}`,
  `- ${link("Community guidelines", "/guidelines")}`,
];

const OPTIONAL = [
  `- ${link("Sponsor DevTrack", "/sponsor")}`,
  `- ${link("Privacy policy", "/privacy-policy")}`,
  `- ${link("Terms of service", "/terms")}`,
  `- ${link("Contact", "/contact")}`,
];

function boards(): string[] {
  return [
    `- By language: ${TOP_LANGUAGES.map((l) => link(l.name, `/top/${l.slug}`)).join(", ")}`,
    `- By country: ${TOP_COUNTRIES.map((c) => link(c.name.replace(/^the /, ""), `/top/country/${c.slug}`)).join(", ")}`,
  ];
}

/** The short index at /llms.txt. */
export function llmsTxt(): string {
  return [
    "# DevTrack",
    "",
    `> ${SUMMARY}`,
    "",
    IDENTITY,
    "",
    `DevTrack is developed in the open on GitHub, where contributors of every experience level are welcome. Everything below in more detail, with answers to common questions: ${link("llms-full.txt", "/llms-full.txt")}.`,
    "",
    "## Public pages",
    "",
    ...PAGES.map((p) => `- ${link(p.name, p.path)}: ${p.about}`),
    PROFILE_LINE,
    "",
    "## Guides",
    "",
    ...GUIDES.map(
      (g) => `- ${link(g.title, `/guides/${g.slug}`)}: ${g.description}`
    ),
    "",
    "## Top developers",
    "",
    ...boards(),
    "",
    "## For developers and contributors",
    "",
    ...CONTRIBUTE,
    "",
    "## Optional",
    "",
    ...OPTIONAL,
    "",
  ].join("\n");
}

/** Everything at /llms-full.txt: the index plus every answer, in full. */
export function llmsFullTxt(): string {
  const tiers = Object.entries(TIER_THRESHOLDS)
    .map(([tier, min]) => `${tier[0].toUpperCase()}${tier.slice(1)} (${min}+)`)
    .join(", ");
  return [
    "# DevTrack",
    "",
    `> ${SUMMARY}`,
    "",
    IDENTITY,
    "",
    `Site: ${url("/")}`,
    `Source code: ${REPO_URL}`,
    `Short index: ${url("/llms.txt")}`,
    "",
    "## Public pages",
    "",
    ...PAGES.map((p) => `- ${link(p.name, p.path)}: ${p.about}`),
    PROFILE_LINE,
    "",
    "## The DevTrack score in brief",
    "",
    `- Score: 0 to 1000. Tiers: ${tiers}.`,
    `- XP and levels come from lifetime totals: ${XP_PER.commit} XP per commit, ${XP_PER.pr} per pull request, ${XP_PER.review} per review.`,
    `- Full explanation: ${link("How the DevTrack score works", "/guides/devtrack-score")}`,
    "",
    "## Frequently asked questions",
    "",
    ...FAQ.flatMap((item) => [`### ${item.q}`, "", item.a, ""]),
    "## Guides",
    "",
    ...GUIDES.flatMap((g) => [
      `### ${link(g.title, `/guides/${g.slug}`)}`,
      "",
      `Published ${g.published}, updated ${g.updated}.`,
      "",
      g.description,
      "",
      ...g.faq.flatMap((item) => [`- **${item.q}** ${item.a}`]),
      "",
    ]),
    "## Top developer boards",
    "",
    `The most-followed GitHub developers, refreshed daily, with each one's streak, contributions and where they'd rank on DevTrack. Hub: ${url("/top")}`,
    "",
    ...boards(),
    "",
    "## For developers and contributors",
    "",
    ...CONTRIBUTE,
    "",
    "## Optional",
    "",
    ...OPTIONAL,
    "",
  ].join("\n");
}
