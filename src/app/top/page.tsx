import type { Metadata } from "next";
import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import KeyboardStage from "@/components/top/KeyboardStage";
import { FlagWall, LanguageWall } from "@/components/top/Walls";
import { TOP_COUNTRIES, TOP_LANGUAGES } from "@/lib/top-developers";
import {
  JsonLd,
  breadcrumbJsonLd,
  collectionPageJsonLd,
} from "@/lib/seo/json-ld";
import { pageOpenGraph } from "@/lib/seo/metadata";

const DESCRIPTION =
  "The most-followed GitHub developers for JavaScript, TypeScript, Python, Go, Rust and more, and in India, the US, Germany, Brazil and beyond, with their streaks, contributions and DevTrack rank.";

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
    <>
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
        ]}
      />
      <PageHero
        title="Top developers"
        className="tp-hub"
        stage={
          <KeyboardStage
            languages={[...TOP_LANGUAGES]}
            countries={TOP_COUNTRIES.map(({ slug, name }) => ({
              slug,
              name: name.replace(/^the /, ""),
            }))}
          />
        }
      >
        <div className="nd-row">
          <a href="#languages" className="nd-btn">
            Pick a language
          </a>
          <a href="#countries" className="nd-btn nd-btn-alt">
            Pick a country
          </a>
        </div>
      </PageHero>

      <section aria-labelledby="languages" className="nd-section">
        <h2 id="languages" className="nd-h2 mb-6 scroll-mt-24">
          By language
        </h2>
        <LanguageWall languages={TOP_LANGUAGES} />
      </section>

      <section aria-labelledby="countries">
        <h2 id="countries" className="nd-h2 mb-6 scroll-mt-24">
          By country
        </h2>
        <FlagWall countries={TOP_COUNTRIES} />
      </section>

      <div className="nd-section tp-about">
        <div>
          <p className="nd-h2">Hall of fame</p>
          <p className="tp-about__lead">
            The most-followed developers on GitHub, by language and by country.
            Each list updates daily; open anyone to see their stats and where
            they&apos;d rank on DevTrack.
          </p>
        </div>
        <p>
          Every list comes from GitHub&apos;s own user search: up to 30 people
          with more than 100 followers, most followed first. Language lists
          match the languages of people&apos;s repositories; country lists match
          the location on their GitHub profile. Looking for your own rank
          instead? The{" "}
          <Link href="/leaderboard" className="nd-link">
            GitHub leaderboard
          </Link>{" "}
          ranks DevTrack members by activity, not followers.
        </p>
      </div>
    </>
  );
}
