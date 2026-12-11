import { Github } from "lucide-react";
import Link from "@/components/Link";
import { JsonLd, SITE_URL, breadcrumbJsonLd } from "@/lib/seo/json-ld";
import {
  WRAPPED_SLIDES,
  wrappedFaq,
  wrappedSignInHref,
} from "@/content/wrapped";

/**
 * Year in Code for signed-out visitors and crawlers. The recap itself needs a
 * GitHub sign-in, so this page says what it is, shows what's in it and asks
 * people in. Shared recap links land here too.
 */
export default function WrappedLanding({ year }: { year: number }) {
  const faq = wrappedFaq(year);
  const signIn = wrappedSignInHref(year);

  return (
    <article className="pb-12">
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

      <p className="font-pixel text-xs uppercase tracking-[0.18em] text-[var(--accent)]">
        Year in Code
      </p>
      <h1 className="mt-2 font-pixel text-[clamp(2rem,5vw,3.25rem)] uppercase leading-none text-[var(--foreground)]">
        GitHub Wrapped {year}
      </h1>
      <p className="mt-4 max-w-2xl text-base leading-7 text-[var(--muted-foreground)]">
        Year in Code is a free GitHub Wrapped: sign in with GitHub and DevTrack
        turns your {year} into a short recap you can share, built from your real
        commits, pull requests and contribution calendar.
      </p>

      <div className="-m-1 mt-8 flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center">
        <a href={signIn} className="px-btn">
          <Github className="h-4 w-4" aria-hidden="true" />
          See your {year} recap
        </a>
        <Link href="/leaderboard" className="px-btn px-btn-ghost">
          Browse the leaderboard
        </Link>
      </div>

      <section aria-labelledby="wrapped-slides" className="mt-14">
        <h2
          id="wrapped-slides"
          className="font-pixel text-sm uppercase tracking-[0.14em] text-[var(--muted-foreground)]"
        >
          What&apos;s in your recap
        </h2>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {WRAPPED_SLIDES.map((slide, i) => (
            <li key={slide.name} className="px-frame bg-[var(--card)] p-4">
              <p className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--accent)]">
                Level {i + 1}
              </p>
              <h3 className="mt-2 font-semibold text-[var(--card-foreground)]">
                {slide.name}
              </h3>
              <p className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">
                {slide.about}
              </p>
            </li>
          ))}
        </ol>
      </section>

      <section
        aria-labelledby="wrapped-faq"
        className="px-frame mt-14 bg-[var(--card)] p-6"
      >
        <h2
          id="wrapped-faq"
          className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]"
        >
          Questions
        </h2>
        <dl className="mt-4 space-y-4">
          {faq.map((item) => (
            <div key={item.q}>
              <dt className="font-semibold text-[var(--card-foreground)]">
                {item.q}
              </dt>
              <dd className="mt-1 text-sm leading-6 text-[var(--muted-foreground)]">
                {item.a}
              </dd>
            </div>
          ))}
        </dl>
      </section>

      <p className="mt-10 text-sm leading-6 text-[var(--muted-foreground)]">
        Want the year-round view? Your{" "}
        <Link
          href="/guides/github-streak"
          className="text-[var(--accent)] hover:underline"
        >
          GitHub streak
        </Link>
        , score and rank update every day on the{" "}
        <Link
          href="/leaderboard"
          className="text-[var(--accent)] hover:underline"
        >
          GitHub leaderboard
        </Link>
        .
      </p>
    </article>
  );
}
