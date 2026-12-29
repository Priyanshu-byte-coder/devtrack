import type { CSSProperties } from "react";
import { ArrowRight, Github } from "lucide-react";
import Link from "@/components/Link";
import { BANDS } from "@/components/compare/arena/fighters";
import { FAQ } from "@/content/faq";
import { REPO_URL, type RepoStats } from "../arcade/types";
import Lookup from "./Lookup";
import SignInCta from "./SignInCta";
import css from "./landing.module.css";

const fmt = new Intl.NumberFormat("en-US");

export function CoOp({ stats }: { stats: RepoStats }) {
  const counts = [
    ["Commits", stats.totalCommits],
    ["PRs merged", stats.mergedPRs],
    ["Contributors", stats.contributorCount],
    ["GitHub stars", stats.stars],
  ] as const;
  const goodFirstIssues = `${REPO_URL}/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22`;

  return (
    <section aria-labelledby="coop-heading" className={css.block}>
      <div className={css.wrap}>
        <div className={css.intro}>
          <p className={css.kicker}>Co-op mode</p>
          <h2 id="coop-heading" className={css.heading}>
            Built in public. Ship with us.
          </h2>
          <p className={css.lead}>
            DevTrack is MIT licensed, self-hostable, and built by the developers
            who use it. New to open source? There&apos;s a good first issue
            waiting, and a maintainer who reviews every PR.
          </p>
        </div>

        <dl aria-label="DevTrack on GitHub" className={css.counts}>
          {counts.map(([label, value]) => (
            <div key={label}>
              <dd>{fmt.format(value)}</dd>
              <dt className={css.kicker}>{label}</dt>
            </div>
          ))}
        </dl>

        {stats.contributors.length > 0 && (
          <ul aria-label="Contributors" className={css.people}>
            {stats.contributors.map((c) => (
              <li key={c.login}>
                <a
                  href={c.html_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={c.login}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element -- a small avatar, sized by its address */}
                  <img
                    src={`${c.avatar_url}${c.avatar_url.includes("?") ? "&" : "?"}s=72`}
                    alt={c.login}
                    width={36}
                    height={36}
                    loading="lazy"
                  />
                </a>
              </li>
            ))}
          </ul>
        )}

        <div className={css.introActions}>
          <a
            href={goodFirstIssues}
            target="_blank"
            rel="noopener noreferrer"
            className={css.primary}
          >
            {stats.goodFirstIssues > 0
              ? `${stats.goodFirstIssues} good first ${stats.goodFirstIssues === 1 ? "issue" : "issues"}`
              : "Good first issues"}
          </a>
          <a
            href={`${REPO_URL}/blob/main/CONTRIBUTING.md`}
            target="_blank"
            rel="noopener noreferrer"
            className={css.button}
          >
            <Github size={18} aria-hidden="true" />
            Contributing guide
          </a>
        </div>
      </div>
    </section>
  );
}

const GUIDES = [
  ["/guides/devtrack-score", "How the score works"],
  ["/guides/github-stats-readme", "README badges"],
  ["/guides/github-streak", "GitHub streaks"],
  ["/guides", "All guides"],
];

export function Faq() {
  return (
    <section aria-labelledby="faq-heading" className={css.block}>
      <div className={`${css.wrap} ${css.split}`}>
        <div className={css.intro}>
          <p className={css.kicker}>Questions</p>
          <h2 id="faq-heading" className={css.heading}>
            FAQ
          </h2>
          <p className={css.lead}>
            Most answers are here. The rest are in the guides.
          </p>
          <ul className={css.guides}>
            {GUIDES.map(([href, label]) => (
              <li key={href}>
                <Link href={href}>
                  {label}
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </div>

        <ol className={css.faq}>
          {FAQ.map((item) => (
            <li key={item.q}>
              <details>
                <summary>
                  <h3>{item.q}</h3>
                  <span aria-hidden="true" className={css.plus} />
                </summary>
                <p>{item.a}</p>
              </details>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

export function faqJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: FAQ.map((item) => ({
      "@type": "Question",
      name: item.q,
      acceptedAnswer: { "@type": "Answer", text: item.a },
    })),
  };
}

/** The last screen: one more chance to start, or to look someone up. */
export function Continue() {
  return (
    <section aria-labelledby="continue-heading" className={css.block}>
      <div className={css.wrap}>
        <div className={css.end}>
          <div className={css.lights} aria-hidden="true">
            {BANDS.map((band) => (
              <i
                key={band.key}
                style={{ "--c": band.color } as CSSProperties}
              />
            ))}
          </div>
          <h2 id="continue-heading">Your history is already on GitHub.</h2>
          <p className={css.lead}>
            Sign in and see your rank, tier and streak in under a minute.
          </p>
          <div className={css.endActions}>
            <SignInCta primary />
          </div>
          <p className={css.or}>or</p>
          <Lookup />
        </div>
      </div>
    </section>
  );
}
