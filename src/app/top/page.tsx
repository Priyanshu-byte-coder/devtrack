import type { Metadata } from "next";
import Link from "@/components/Link";
import Hero from "@/components/city/Hero";
import city from "@/components/city/city.module.css";
import board from "@/components/leaderboard/board.module.css";
import { CountryFlag, LanguageIcon } from "@/components/pixel/TopIcons";
import Boards from "@/components/top/Boards";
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
      <Hero>
        <h1 className={board.title}>Top developers</h1>
        <p className={board.intro}>
          The most-followed developers on GitHub, by language and by country.
          Each list updates daily; open anyone to see their stats and where
          they&apos;d rank on DevTrack.
        </p>
        <p className={board.intro}>
          Every list comes from GitHub&apos;s own user search: up to 30 people
          with more than 100 followers, most followed first. Language lists
          match the languages of people&apos;s repositories; country lists match
          the location on their GitHub profile. Looking for your own rank
          instead? The{" "}
          <Link href="/leaderboard" className={board.link}>
            GitHub leaderboard
          </Link>{" "}
          ranks DevTrack members by activity, not followers.
        </p>
      </Hero>

      <div className={city.page}>
        <Boards
          id="languages-heading"
          heading="By language"
          links={TOP_LANGUAGES.map((l) => ({
            href: `/top/${l.slug}`,
            label: l.name,
            icon: <LanguageIcon slug={l.slug} />,
          }))}
        />
        <Boards
          id="countries-heading"
          heading="By country"
          links={TOP_COUNTRIES.map((c) => ({
            href: `/top/country/${c.slug}`,
            label: c.name.replace(/^the /, ""),
            icon: <CountryFlag slug={c.slug} />,
          }))}
        />
      </div>
    </>
  );
}
