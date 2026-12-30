import { Github } from "lucide-react";
import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import { JsonLd, SITE_URL, breadcrumbJsonLd } from "@/lib/seo/json-ld";
import {
  WRAPPED_SLIDES,
  wrappedFaq,
  wrappedSignInHref,
} from "@/content/wrapped";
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
 * Year in Code for signed-out visitors and crawlers. The recap itself needs a
 * GitHub sign-in, so this page says what it is, shows what's in it and asks
 * people in. Shared recap links land here too.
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

      <PageHero title={`GitHub Wrapped ${year}`}>
        <p className="max-w-2xl">
          Year in Code is a free GitHub Wrapped: sign in with GitHub and
          DevTrack turns your {year} into a short recap you can share, built
          from your real commits, pull requests and contribution calendar.
        </p>
        <div className="nd-row">
          <a href={signIn} className="nd-btn">
            <Github className="h-6 w-6" aria-hidden="true" />
            See your {year} recap
          </a>
          <Link href="/leaderboard" className="nd-btn nd-btn-alt">
            Browse the leaderboard
          </Link>
        </div>
      </PageHero>

      <section aria-labelledby="wrapped-slides" className="nd-section">
        <h2 id="wrapped-slides" className="nd-h2">
          What&apos;s in your recap
        </h2>
        <ol className="wl-slides">
          {WRAPPED_SLIDES.map((slide, i) => (
            <li key={slide.name} style={{ color: COLORS[i] }}>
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
