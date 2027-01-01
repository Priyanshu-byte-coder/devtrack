import type { Metadata } from "next";
import Link from "@/components/Link";
import PageHero from "@/components/nd/PageHero";
import KeyboardStage from "@/components/top/KeyboardStage";
import { TOP_COUNTRIES, TOP_LANGUAGES } from "@/lib/top-developers";
import {
  JsonLd,
  breadcrumbJsonLd,
  collectionPageJsonLd,
} from "@/lib/seo/json-ld";
import { pageOpenGraph } from "@/lib/seo/metadata";

const DESCRIPTION =
  "The most-followed GitHub developers for JavaScript, TypeScript, Python, Go, Rust and more, and in India, the US, Germany, Brazil and beyond, with their streaks, contributions and tier.";

export const metadata: Metadata = {
  title: "Most followed GitHub developers",
  description: DESCRIPTION,
  alternates: { canonical: "/top" },
  openGraph: pageOpenGraph({
    title: "Most followed developers on GitHub · DevTrack",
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
            name: "Most followed GitHub developers by language and country",
            description: DESCRIPTION,
            path: "/top",
            items: [
              {
                name: "Most followed developers by language",
                path: "/top/languages",
              },
              {
                name: "Most followed developers by country",
                path: "/top/countries",
              },
            ],
          }),
          breadcrumbJsonLd([
            { name: "DevTrack", path: "/" },
            { name: "Most followed", path: "/top" },
          ]),
        ]}
      />
      <PageHero
        title="Most followed devs"
        className="tp-screen tp-hub"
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
        <p className="nd-note">
          Sorted by GitHub followers. For rankings by activity, see the{" "}
          <Link href="/leaderboard" className="nd-link">
            Leaderboard
          </Link>
          .
        </p>
        <div className="nd-row tp-options">
          <Link href="/top/languages" className="nd-btn">
            Pick a language
          </Link>
          <Link href="/top/countries" className="nd-btn nd-btn-alt">
            Pick a country
          </Link>
        </div>
      </PageHero>
    </>
  );
}
