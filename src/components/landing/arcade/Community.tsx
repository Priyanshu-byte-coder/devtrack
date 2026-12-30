import { Suspense } from "react";
import Link from "@/components/Link";
import { FAQ } from "@/content/faq";
import HeroSignInCta from "./HeroSignInCta";
import { REPO_URL, type RepoStats } from "./types";

const GOOD_FIRST_ISSUES = `${REPO_URL}/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22`;
/** Faces shown; the rest are one click away on GitHub. */
const FACES = 12;

export function CoOp({ stats }: { stats: Promise<RepoStats> }) {
  return (
    <section
      id="coop"
      aria-labelledby="coop-heading"
      className="lp-coop"
      data-scene="heart"
      data-line="Someone fixed my left arm in a PR once."
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="coop-heading">Built by its players</h2>
          <p>
            DevTrack is MIT licensed and self-hostable. New to open source?
            There&apos;s a good first issue waiting, and a maintainer reviews
            every PR.
          </p>
          <Suspense fallback={<RepoNumbers />}>
            <LiveRepoNumbers stats={stats} />
          </Suspense>
          <div className="lp-row">
            <a
              href={GOOD_FIRST_ISSUES}
              target="_blank"
              rel="noopener noreferrer"
              className="nd-btn"
            >
              Good first issues
            </a>
            <a
              href={`${REPO_URL}/blob/main/CONTRIBUTING.md`}
              target="_blank"
              rel="noopener noreferrer"
              className="nd-btn nd-btn-alt"
            >
              Contributing guide
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}

async function LiveRepoNumbers({ stats }: { stats: Promise<RepoStats> }) {
  return <RepoNumbers stats={await stats} />;
}

/** Without stats, or where GitHub gave none, a dash: 0 would be untrue. */
function RepoNumbers({ stats }: { stats?: RepoStats }) {
  const numbers: Array<[label: string, value: number | undefined]> = [
    ["contributors", stats?.contributorCount],
    ["merged PRs", stats?.mergedPRs],
    ["commits", stats?.totalCommits],
    ["GitHub stars", stats?.stars],
  ];
  return (
    <>
      <ul className="lp-stats" aria-label="DevTrack on GitHub">
        {numbers.map(([label, value]) => (
          <li key={label}>
            <b>{value ? value.toLocaleString("en-US") : "–"}</b>
            {label}
          </li>
        ))}
      </ul>
      <ul className="lp-faces" aria-label="Top contributors">
        {stats?.contributors.slice(0, FACES).map((c) => (
          <li key={c.login}>
            <a
              href={c.html_url}
              target="_blank"
              rel="noopener noreferrer"
              title={c.login}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- GitHub avatar, sized by the URL */}
              <img
                src={`${c.avatar_url}${c.avatar_url.includes("?") ? "&" : "?"}s=80`}
                alt={c.login}
                width={40}
                height={40}
                loading="lazy"
              />
            </a>
          </li>
        ))}
      </ul>
    </>
  );
}

const GUIDES = [
  { href: "/guides/devtrack-score", label: "How the score works" },
  { href: "/guides/github-stats-readme", label: "README badges" },
  { href: "/guides/github-streak", label: "GitHub streaks" },
  { href: "/guides", label: "All guides" },
];

export function Faq() {
  return (
    <section
      id="faq"
      aria-labelledby="faq-heading"
      className="lp-faq"
      data-scene="question"
      data-line="Ask me anything. I'm 365 blocks deep in this."
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="faq-heading">Questions</h2>
          <div>
            {FAQ.map((item, i) => (
              <details key={item.q} name="faq" open={i === 0}>
                <summary>
                  <h3>{item.q}</h3>
                </summary>
                <p>{item.a}</p>
              </details>
            ))}
          </div>
          <nav aria-label="Guides" className="lp-chips">
            {GUIDES.map((guide) => (
              <Link key={guide.href} href={guide.href}>
                {guide.label}
              </Link>
            ))}
          </nav>
        </div>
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

export function Continue() {
  return (
    <section
      id="play"
      aria-labelledby="continue-heading"
      className="lp-continue"
      data-scene="orbit"
    >
      <div className="lp-pin">
        <div className="lp-copy" data-copy>
          <h2 id="continue-heading">Continue?</h2>
          <p>
            Free forever, open source, one click with GitHub. You just scrolled
            your way to Legend. Now go see your real score.
          </p>
          <div className="lp-row">
            <HeroSignInCta />
            <a href="#main-content" className="nd-btn nd-btn-alt">
              Look someone up
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
