import type { Metadata } from "next";
import Link from "@/components/Link";
import DevLookup from "@/components/landing/arcade/DevLookup";
import {
  JsonLd,
  breadcrumbJsonLd,
  faqPageJsonLd,
  webApplicationJsonLd,
} from "@/lib/seo/json-ld";
import { pageOpenGraph } from "@/lib/seo/metadata";

/**
 * "What's my GitHub rank?" as a page of its own. The lookup already worked
 * from the homepage and the leaderboard, but nothing answered the search
 * people actually type, so there was no page for search engines to rank.
 */

const DESCRIPTION =
  "Check any GitHub username for free: estimated global rank, contributions, streaks, commits, pull requests, code reviews, level and XP. No sign-up needed.";

// Every answer describes what /u/<login> shows today (GuestProfileView).
const FAQ = [
  {
    q: "How do I check my GitHub rank?",
    a: "Type your GitHub username into the rank checker at devtrack.live/github-rank. DevTrack opens your profile page with an estimate of where you would rank on its global GitHub leaderboard, plus your contributions and streaks for the last year and your all-time commits, pull requests and code reviews.",
  },
  {
    q: "Does GitHub have an official ranking of developers?",
    a: "No. GitHub has no leaderboard of its users. Third-party tools such as DevTrack rank developers from their public GitHub activity.",
  },
  {
    q: "Why is my rank an estimate?",
    a: "Until you sign in, you aren't on the leaderboard, so DevTrack works out where your public activity would place you among the people who are. Sign in with GitHub to claim your profile and get a real rank that updates daily.",
  },
  {
    q: "Is it free, and do I need an account?",
    a: "It's free and needs no account. You can look up anyone on GitHub, yourself or a friend. Only the owner of a GitHub account can claim its profile.",
  },
];

export const metadata: Metadata = {
  title: "GitHub rank checker and profile analyzer",
  description: DESCRIPTION,
  alternates: { canonical: "/github-rank" },
  openGraph: pageOpenGraph({
    title: "What's my GitHub rank? · DevTrack",
    description:
      "Look up any GitHub username: estimated rank, streaks, commits, PRs and reviews.",
    url: "/github-rank",
  }),
};

const SHOWS = [
  "An estimated rank on the global GitHub leaderboard, or the real rank for DevTrack members",
  "Contributions, active days and the longest streak over the last year",
  "The current coding streak",
  "All-time commits, pull requests and code reviews",
  "Level and XP, worked out from those lifetime totals",
];

export default function GitHubRankPage() {
  return (
    <div className="pb-10">
      <JsonLd
        data={[
          webApplicationJsonLd({
            name: "GitHub rank checker",
            description: DESCRIPTION,
            path: "/github-rank",
          }),
          breadcrumbJsonLd([
            { name: "DevTrack", path: "/" },
            { name: "GitHub rank checker", path: "/github-rank" },
          ]),
          faqPageJsonLd(FAQ),
        ]}
      />
      <p className="font-pixel text-xs uppercase tracking-[0.18em] text-[var(--accent)]">
        Score attack
      </p>
      <h1 className="mt-2 font-pixel text-[clamp(2rem,5vw,3.25rem)] uppercase leading-none text-[var(--foreground)]">
        What&apos;s my GitHub rank?
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">
        Enter any GitHub username to see where that developer would rank on the
        DevTrack GitHub leaderboard, with their streaks, commits, pull requests
        and code reviews. It works for anyone on GitHub, with no sign-up and
        nothing to install.
      </p>

      <section
        aria-label="Check a GitHub username"
        className="px-frame px-frame-accent mt-8 max-w-2xl bg-[var(--card)] p-5 sm:p-6"
      >
        <DevLookup />
      </section>

      <section aria-labelledby="shows-heading" className="mt-12 max-w-2xl">
        <h2
          id="shows-heading"
          className="font-pixel text-xl uppercase text-[var(--foreground)]"
        >
          What the profile analyzer shows
        </h2>
        <ul className="mt-4 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--muted-foreground)]">
          {SHOWS.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
        <p className="mt-4 text-sm leading-6 text-[var(--muted-foreground)]">
          The rank comes from the DevTrack score, a number from 0 to 1000 built
          from consistency, pull requests and reviews, commits and how many
          repositories someone works in.{" "}
          <Link
            href="/guides/devtrack-score"
            className="text-[var(--accent)] hover:underline"
          >
            How DevTrack ranks developers
          </Link>{" "}
          explains every part of it.
        </p>
      </section>

      <section aria-labelledby="rank-faq-heading" className="mt-12 max-w-2xl">
        <h2
          id="rank-faq-heading"
          className="font-pixel text-xl uppercase text-[var(--foreground)]"
        >
          Questions
        </h2>
        <div className="mt-4 space-y-5">
          {FAQ.map(({ q, a }) => (
            <div key={q}>
              <h3 className="text-sm font-semibold text-[var(--card-foreground)]">
                {q}
              </h3>
              <p className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">
                {a}
              </p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="more-heading" className="mt-12 max-w-2xl">
        <h2
          id="more-heading"
          className="font-pixel text-sm uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
        >
          Keep going
        </h2>
        <ul className="mt-4 space-y-2 text-sm leading-6">
          <li>
            <Link
              href="/leaderboard"
              className="text-[var(--accent)] hover:underline"
            >
              The global GitHub leaderboard
            </Link>
            <span className="text-[var(--muted-foreground)]">
              : everyone who has claimed their profile, ranked daily
            </span>
          </li>
          <li>
            <Link
              href="/compare"
              className="text-[var(--accent)] hover:underline"
            >
              Compare two GitHub profiles
            </Link>
            <span className="text-[var(--muted-foreground)]">
              : any two users, head to head
            </span>
          </li>
          <li>
            <Link href="/top" className="text-[var(--accent)] hover:underline">
              Top GitHub developers
            </Link>
            <span className="text-[var(--muted-foreground)]">
              : the most-followed developers by language and country
            </span>
          </li>
        </ul>
      </section>
    </div>
  );
}
