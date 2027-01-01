import type { Metadata } from "next";
import type { CSSProperties } from "react";
import Link from "@/components/Link";
import { Coffee, Heart } from "lucide-react";
import { AnimatedNumber } from "@/components/motion/AnimatedNumber";
import PageHero from "@/components/nd/PageHero";
import CoinStage from "@/components/sponsor/CoinStage";
import { fetchRepoStats } from "@/lib/repo-stats";
import { getPublicSupporters } from "@/lib/supporters";
import { SPONSOR_LINKS } from "@/lib/sponsor-links";
import "@/components/sponsor/sponsor.css";

export const metadata: Metadata = {
  title: "Sponsor",
  description:
    "DevTrack is free and open source. Sponsor it on GitHub, buy the team a chai, or put your developer tool in front of developers who ship.",
  alternates: { canonical: "/sponsor" },
};

// Supporters and repo stats are cached upstream; rebuild hourly.
export const revalidate = 3600;

const PERKS = [
  {
    title: "Sponsor badge",
    color: "var(--c-gold)",
    body: "A sponsor badge on your public profile and next to your name on the leaderboard.",
  },
  {
    title: "Supporters wall",
    color: "var(--c-cyan)",
    body: "Your avatar on this page, linked to your profile (public profiles only).",
  },
  {
    title: "Keep it free",
    color: "var(--c-green)",
    body: "Pays for hosting, GitHub API quota and new game modes, so DevTrack stays free.",
  },
];

export default async function SponsorPage() {
  const [stats, supporters] = await Promise.all([
    fetchRepoStats(),
    getPublicSupporters(),
  ]);

  const reach = [
    { label: "GitHub stars", value: stats.stars, color: "var(--c-gold)" },
    {
      label: "Contributors",
      value: stats.contributorCount,
      color: "var(--c-cyan)",
    },
    { label: "PRs merged", value: stats.mergedPRs, color: "var(--c-purple)" },
    {
      label: "Good first issues",
      value: stats.goodFirstIssues,
      color: "var(--c-orange)",
    },
  ];

  return (
    <main className="nd-frame">
      <PageHero
        className="sp-hero"
        title="Keep the arcade running"
        stage={<CoinStage supporters={supporters} />}
      >
        <div className="nd-row">
          <a
            href={SPONSOR_LINKS.github}
            target="_blank"
            rel="noopener noreferrer"
            className="nd-btn sp-go"
          >
            <Heart aria-hidden="true" />
            Sponsor on GitHub
          </a>
          <a
            href={SPONSOR_LINKS.chai}
            target="_blank"
            rel="noopener noreferrer"
            className="nd-btn nd-btn-alt"
            style={{ "--line": "var(--c-gold)" } as CSSProperties}
          >
            <Coffee className="h-5 w-5" aria-hidden="true" />
            Buy us a chai
          </a>
        </div>
        <p>
          DevTrack is free, MIT licensed and built in public. Sponsorships pay
          for hosting and GitHub API quota, and fund new features.
        </p>
      </PageHero>

      <section aria-labelledby="perks-heading" className="nd-section">
        <h2 id="perks-heading" className="nd-h2">
          What sponsors get
        </h2>
        <ul className="sp-perks nd-bleed">
          {PERKS.map((perk) => (
            <li
              key={perk.title}
              style={{ "--line": perk.color } as CSSProperties}
            >
              <h3>{perk.title}</h3>
              <p>{perk.body}</p>
            </li>
          ))}
        </ul>
      </section>

      <section
        aria-labelledby="company-heading"
        className="nd-section sp-company"
      >
        <h2 id="company-heading" className="nd-h2">
          For companies
        </h2>
        <p>
          One sponsor slot sits on the leaderboard, the page developers come
          back to. It&apos;s clearly labelled, with no tracking scripts and no
          pop-ups. A sponsorship can also include a logo in the GitHub README.
        </p>
        <dl className="sp-stats">
          {reach.map((s) => (
            <div key={s.label} style={{ "--line": s.color } as CSSProperties}>
              <dt>{s.label}</dt>
              <dd>
                <AnimatedNumber value={s.value} />
              </dd>
            </div>
          ))}
        </dl>
        <Link href="/contact" className="nd-btn nd-btn-alt">
          Talk to us
        </Link>
      </section>

      <section aria-labelledby="supporters-heading" className="nd-section">
        <h2 id="supporters-heading" className="nd-h2">
          Supporters
        </h2>
        {supporters.length === 0 ? (
          <p className="sp-empty">No public supporters yet. Be player one.</p>
        ) : (
          <ul className="sp-wall">
            {supporters.map((login) => (
              <li key={login}>
                <Link href={`/u/${login.toLowerCase()}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
                  <img
                    src={`https://avatars.githubusercontent.com/${encodeURIComponent(login)}?s=264`}
                    alt=""
                    width={132}
                    height={132}
                    loading="lazy"
                  />
                  @{login}
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
