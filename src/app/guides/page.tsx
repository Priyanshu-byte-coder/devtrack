import type { Metadata } from "next";
import BookStage from "@/components/guides/BookStage";
import GuideRow from "@/components/guides/GuideRow";
import PageHero from "@/components/nd/PageHero";
import { GUIDES } from "@/content/guides";
import {
  JsonLd,
  breadcrumbJsonLd,
  collectionPageJsonLd,
} from "@/lib/seo/json-ld";
import { pageOpenGraph } from "@/lib/seo/metadata";

const DESCRIPTION =
  "Short, practical guides: add GitHub stats to your README, keep a GitHub streak, compare two GitHub profiles, and how the DevTrack score works.";

export const metadata: Metadata = {
  title: "GitHub stats guides",
  description: DESCRIPTION,
  alternates: { canonical: "/guides" },
  openGraph: pageOpenGraph({
    title: "DevTrack guides",
    description: "GitHub stats, streaks and profiles, explained.",
    url: "/guides",
  }),
};

export default function GuidesIndex() {
  return (
    <>
      <JsonLd
        data={[
          collectionPageJsonLd({
            name: "GitHub stats guides",
            description: DESCRIPTION,
            path: "/guides",
            items: GUIDES.map((g) => ({
              name: g.title,
              path: `/guides/${g.slug}`,
            })),
          }),
          breadcrumbJsonLd([
            { name: "DevTrack", path: "/" },
            { name: "Guides", path: "/guides" },
          ]),
        ]}
      />
      <PageHero
        title="Guides"
        className="gd-hero"
        stage={<BookStage slugs={GUIDES.map((guide) => guide.slug)} />}
      >
        <a href="#chapters" className="nd-btn">
          Open the book
        </a>
      </PageHero>

      <p className="nd-bleed gd-tape">
        <b>Strategy guide</b>
        <span>Practical answers about GitHub stats, streaks and profiles.</span>
      </p>

      <ol id="chapters" className="nd-section gd-list scroll-mt-14">
        {GUIDES.map((guide, i) => (
          <GuideRow key={guide.slug} guide={guide} chapter={i + 1}>
            <p>{guide.description}</p>
            <p className="gd-row__read" aria-hidden="true">
              Read ▶
            </p>
          </GuideRow>
        ))}
      </ol>
    </>
  );
}
