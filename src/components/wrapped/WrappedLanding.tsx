import type { CSSProperties } from "react";
import { Github } from "lucide-react";
import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import { JsonLd, SITE_URL, breadcrumbJsonLd } from "@/lib/seo/json-ld";
import {
  WRAPPED_SLIDES,
  wrappedFaq,
  wrappedSignInHref,
} from "@/content/wrapped";
import YearStage from "./YearStage";
import "./wrapped-landing.css";

/** One colour a slide, as in the recap. */
const COLORS = [
  "#ffbe2e",
  "#ff7a2b",
  "#5c93ff",
  "#4b9cff",
  "#c98bff",
  "#22d8ff",
  "#9db4ff",
  "#ff5fae",
];

/**
 * Year in Code for signed-out visitors, crawlers and shared recap links. The
 * recap itself needs a GitHub sign-in, so this page shows what's in it and
 * asks people in.
 */
export default function WrappedLanding({ year }: { year: number }) {
  const faq = wrappedFaq(year);
  const signIn = wrappedSignInHref(year);

  return (
    <article>
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "WebPage",
            "@id": `${SITE_URL}/wrapped`,
            url: `${SITE_URL}/wrapped`,
            name: `GitHub Wrapped ${year}: your year in code`,
            isPartOf: { "@id": `${SITE_URL}/#website` },
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: faq.map((item) => ({
              "@type": "Question",
              name: item.q,
              acceptedAnswer: { "@type": "Answer", text: item.a },
            })),
          },
          breadcrumbJsonLd([
            { name: "DevTrack", path: "/" },
            { name: "Year in Code", path: "/wrapped" },
          ]),
        ]}
      />

      <PageHero
        className="wl-hero"
        title={`GitHub Wrapped ${year}`}
        stage={<YearStage key={year} year={year} />}
      >
        <div className="nd-row">
          <a href={signIn} className="nd-btn">
            <Github className="h-6 w-6" aria-hidden="true" />
            See your {year} recap
          </a>
          <Link href="/leaderboard" className="nd-btn nd-btn-alt">
            Browse the leaderboard
          </Link>
        </div>
        <p>
          Year in Code is a free GitHub Wrapped: sign in with GitHub and
          DevTrack turns your {year} into a short recap you can share, built
          from your real commits, pull requests and contribution calendar.
        </p>
      </PageHero>

      <section aria-labelledby="wrapped-slides" className="nd-section">
        <h2 id="wrapped-slides" className="nd-h2">
          What&apos;s in your recap
        </h2>
        <ol className="wl-slides nd-bleed">
          {WRAPPED_SLIDES.map((slide, i) => (
            <li key={slide.name} style={{ "--c": COLORS[i] } as CSSProperties}>
              <h3>{slide.name}</h3>
              <p>{slide.about}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="wrapped-faq">
        <h2 id="wrapped-faq" className="nd-h2">
          Questions
        </h2>
        <dl className="wl-faq">
          {faq.map((item) => (
            <div key={item.q}>
              <dt>{item.q}</dt>
              <dd>{item.a}</dd>
            </div>
          ))}
        </dl>
        <a href={signIn} className="nd-btn wl-go">
          <Github className="h-6 w-6" aria-hidden="true" />
          Sign in with GitHub
        </a>
      </section>

      <p className="mt-12 text-lg text-[var(--muted-foreground)]">
        Want the year-round view? Your{" "}
        <Link href="/guides/github-streak" className="nd-link">
          GitHub streak
        </Link>
        , score and rank update every day on the{" "}
        <Link href="/leaderboard" className="nd-link">
          GitHub leaderboard
        </Link>
        .
      </p>
    </article>
  );
}
