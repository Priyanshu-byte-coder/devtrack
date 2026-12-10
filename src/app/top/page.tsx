import type { Metadata } from "next";
import Link from "@/components/Link";
import { RevealGroup, RevealItem } from "@/components/motion/Reveal";
import { CountryFlag, LanguageIcon } from "@/components/pixel/TopIcons";
import { TOP_COUNTRIES, TOP_LANGUAGES } from "@/lib/top-developers";
import {
  JsonLd,
  breadcrumbJsonLd,
  collectionPageJsonLd,
  faqPageJsonLd,
} from "@/lib/seo/json-ld";
import { pageOpenGraph } from "@/lib/seo/metadata";

// Kept under 160 characters so results don't cut it off.
const DESCRIPTION =
  "The most-followed GitHub developers by language (Python, JavaScript, Go, Rust and more) and by country (India, the US, Germany and more), updated daily.";

// Every answer restates what the page already says about how the lists work.
const FAQ = [
  {
    q: "How are the top GitHub developers chosen?",
    a: "Each list comes from GitHub's own user search: up to 30 people with more than 100 followers, most followed first. Language lists match the languages of people's repositories; country lists match the location on their GitHub profile.",
  },
  {
    q: "Why am I not on the list for my country or language?",
    a: "Country lists only see the location field on your GitHub profile, so it has to name the country. Language lists look at your repositories' languages. Both need more than 100 followers, and each list holds 30 people.",
  },
  {
    q: "How is this different from the DevTrack leaderboard?",
    a: "These lists rank by followers, so they show the best-known developers. The DevTrack leaderboard ranks members by recent activity (streaks, commits, pull requests and reviews), so anyone who signs in with GitHub can climb it.",
  },
  {
    q: "How often are the lists updated?",
    a: "Every list updates daily. Open any developer to see their GitHub stats and where they would rank on DevTrack.",
  },
];

export const metadata: Metadata = {
  title: "Top GitHub developers",
  description: DESCRIPTION,
  alternates: { canonical: "/top" },
  openGraph: pageOpenGraph({
    title: "Top developers on GitHub · DevTrack",
    description: "The most-followed GitHub developers, language by language.",
    url: "/top",
  }),
};

export default function TopDevelopersHub() {
  return (
    <div className="pb-10">
      <JsonLd
        data={[
          collectionPageJsonLd({
            name: "Top GitHub developers by language and country",
            description: DESCRIPTION,
            path: "/top",
            items: [
              ...TOP_LANGUAGES.map((l) => ({
                name: `Top ${l.name} developers`,
                path: `/top/${l.slug}`,
              })),
              ...TOP_COUNTRIES.map((c) => ({
                name: `Top developers in ${c.name}`,
                path: `/top/country/${c.slug}`,
              })),
            ],
          }),
          breadcrumbJsonLd([
            { name: "DevTrack", path: "/" },
            { name: "Top developers", path: "/top" },
          ]),
          faqPageJsonLd(FAQ),
        ]}
      />
      <p className="font-pixel text-xs uppercase tracking-[0.18em] text-[var(--accent)]">
        Hall of fame
      </p>
      <h1 className="mt-2 font-pixel text-[clamp(2rem,5vw,3.25rem)] uppercase leading-none text-[var(--foreground)]">
        Top GitHub developers
      </h1>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">
        The most-followed developers on GitHub, by language and by country. Each
        list updates daily; open anyone to see their stats and where they&apos;d
        rank on DevTrack.
      </p>
      <p className="mt-3 max-w-2xl text-sm leading-6 text-[var(--muted-foreground)]">
        Every list comes from GitHub&apos;s own user search: up to 30 people
        with more than 100 followers, most followed first. Language lists match
        the languages of people&apos;s repositories; country lists match the
        location on their GitHub profile. Looking for your own rank instead? The{" "}
        <Link
          href="/leaderboard"
          className="text-[var(--accent)] hover:underline"
        >
          GitHub leaderboard
        </Link>{" "}
        ranks DevTrack members by activity, not followers.
      </p>

      <h2 className="mt-10 font-pixel text-sm uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
        By language
      </h2>

      <RevealGroup
        as="ul"
        className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
        stagger={0.03}
      >
        {TOP_LANGUAGES.map((language) => (
          <RevealItem as="li" key={language.slug} className="min-w-0">
            <Link
              href={`/top/${language.slug}`}
              className="group px-frame flex flex-col items-center gap-2 bg-[var(--card)] px-3 py-3 text-center sm:flex-row sm:gap-3 sm:px-4 sm:text-left transition-colors hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <span className="flex h-10 w-11 shrink-0 items-center justify-center">
                <LanguageIcon
                  slug={language.slug}
                  className="transition-transform duration-150 motion-safe:group-hover:-translate-y-1"
                />
              </span>
              <span className="w-full min-w-0 flex-1 truncate font-pixel text-sm uppercase text-[var(--card-foreground)]">
                {language.name}
              </span>
              <span
                aria-hidden="true"
                className="hidden text-[var(--accent)] sm:inline"
              >
                →
              </span>
            </Link>
          </RevealItem>
        ))}
      </RevealGroup>

      <h2 className="mt-12 font-pixel text-sm uppercase tracking-[0.14em] text-[var(--muted-foreground)]">
        By country
      </h2>
      <RevealGroup
        as="ul"
        className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4"
        stagger={0.03}
      >
        {TOP_COUNTRIES.map((country) => (
          <RevealItem as="li" key={country.slug} className="min-w-0">
            <Link
              href={`/top/country/${country.slug}`}
              className="group px-frame flex flex-col items-center gap-2 bg-[var(--card)] px-3 py-3 text-center sm:flex-row sm:gap-3 sm:px-4 sm:text-left transition-colors hover:bg-[var(--control)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
            >
              <CountryFlag
                slug={country.slug}
                className="shrink-0 transition-transform duration-150 motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:-rotate-3"
              />
              <span className="w-full min-w-0 flex-1 truncate text-sm font-semibold text-[var(--card-foreground)]">
                {country.name.replace(/^the /, "")}
              </span>
              <span
                aria-hidden="true"
                className="hidden text-[var(--accent)] sm:inline"
              >
                →
              </span>
            </Link>
          </RevealItem>
        ))}
      </RevealGroup>

      <section aria-labelledby="top-faq-heading" className="mt-14 max-w-2xl">
        <h2
          id="top-faq-heading"
          className="font-pixel text-xl uppercase text-[var(--foreground)]"
        >
          About these lists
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
    </div>
  );
}
