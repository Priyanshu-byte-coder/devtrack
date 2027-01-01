import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { GUIDES, findGuide } from "@/content/guides";
import { JsonLd, SITE_URL, organizationRef } from "@/lib/seo/json-ld";
import { pageOpenGraph } from "@/lib/seo/metadata";
import Breadcrumbs from "@/components/seo/Breadcrumbs";
import GuideContents from "@/components/guides/GuideContents";
import GuideIcon from "@/components/guides/GuideIcon";
import GuideRow from "@/components/guides/GuideRow";
import { withHeadingIds } from "@/components/guides/headings";
import { guideLook } from "@/components/guides/looks";

export const dynamicParams = false;

export function generateStaticParams() {
  return GUIDES.map((g) => ({ slug: g.slug }));
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const guide = findGuide(slug);
  if (!guide) return { title: "Guides" };
  const path = `/guides/${guide.slug}`;
  return {
    title: guide.seoTitle ?? guide.title,
    description: guide.description,
    alternates: { canonical: path },
    // No image: the segment's opengraph-image draws this guide's own card.
    openGraph: pageOpenGraph(
      {
        type: "article",
        title: guide.title,
        description: guide.description,
        url: path,
        publishedTime: guide.published,
        modifiedTime: guide.updated,
      },
      { image: false }
    ),
  };
}

const dateFmt = new Intl.DateTimeFormat("en-US", {
  month: "long",
  day: "numeric",
  year: "numeric",
  timeZone: "UTC",
});

export default async function GuidePage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const guide = findGuide(slug);
  if (!guide) notFound();

  const path = `/guides/${guide.slug}`;
  const at = GUIDES.indexOf(guide);
  // The next guide first, then the rest in order.
  const others = [...GUIDES.slice(at + 1), ...GUIDES.slice(0, at)];
  const { body, headings } = withHeadingIds(guide.body());

  return (
    <article
      className="gd-article"
      style={{ "--c": guideLook(guide.slug).color } as CSSProperties}
    >
      <JsonLd
        data={[
          {
            "@context": "https://schema.org",
            "@type": "TechArticle",
            headline: guide.title,
            description: guide.description,
            datePublished: guide.published,
            dateModified: guide.updated,
            url: `${SITE_URL}${path}`,
            mainEntityOfPage: `${SITE_URL}${path}`,
            image: `${SITE_URL}${path}/opengraph-image`,
            inLanguage: "en",
            isAccessibleForFree: true,
            isPartOf: { "@id": `${SITE_URL}/#website` },
            author: organizationRef(),
            publisher: organizationRef(),
          },
          {
            "@context": "https://schema.org",
            "@type": "FAQPage",
            mainEntity: guide.faq.map((item) => ({
              "@type": "Question",
              name: item.q,
              acceptedAnswer: { "@type": "Answer", text: item.a },
            })),
          },
        ]}
      />

      <header className="gd-head">
        <div>
          <Breadcrumbs
            items={[
              { name: "Guides", path: "/guides" },
              { name: guide.title, path },
            ]}
          />
          <h1>{guide.title}</h1>
          <p>
            Updated{" "}
            <time dateTime={guide.updated}>
              {dateFmt.format(new Date(guide.updated))}
            </time>
          </p>
        </div>
        <div className="gd-plate" aria-hidden="true">
          {String(at + 1).padStart(2, "0")}
          <GuideIcon slug={guide.slug} />
        </div>
      </header>

      <div className="gd-read">
        <GuideContents
          headings={[...headings, { id: "faq-heading", text: "Quick answers" }]}
        />
        <div className="gd-text">
          {body}
          <section aria-labelledby="faq-heading" className="gd-faq">
            <h2 id="faq-heading">Quick answers</h2>
            <dl>
              {guide.faq.map((item) => (
                <div key={item.q}>
                  <dt>{item.q}</dt>
                  <dd>{item.a}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </div>

      <section aria-labelledby="more-guides" className="nd-section pb-0">
        <h2 id="more-guides" className="nd-h2 mb-6">
          More guides
        </h2>
        <ol className="gd-list gd-more">
          {others.map((g, i) => (
            <GuideRow
              key={g.slug}
              guide={g}
              chapter={GUIDES.indexOf(g) + 1}
              next={i === 0}
            />
          ))}
        </ol>
      </section>
    </article>
  );
}
