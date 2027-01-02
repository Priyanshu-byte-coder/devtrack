import type { Metadata } from "next";

/**
 * The site's 1200x630 share card (app/og/site.jpg). JPEG, because WhatsApp
 * drops preview images over about 300 KB and the PNG is 356 KB.
 */
export const DEFAULT_OG_IMAGE = {
  url: "/og/site.jpg",
  type: "image/jpeg",
  width: 1200,
  height: 630,
  alt: "DevTrack: turn your GitHub activity into a high score",
};

/** Shared by the root layout and every page-level openGraph. */
export const OG_DEFAULTS = {
  siteName: "DevTrack",
  locale: "en_US",
  images: [DEFAULT_OG_IMAGE],
};

type OpenGraph = NonNullable<Metadata["openGraph"]>;

/**
 * A page's `openGraph` replaces the layout's whole object (Next merges
 * metadata one level deep), so a page that sets its own title or url used to
 * lose the share image, site name and type. Wrap every page-level openGraph
 * in this. A page with its own `opengraph-image` file should not pass
 * `images`: the file is only used when the page's openGraph has none.
 */
export function pageOpenGraph(
  og: OpenGraph,
  { image = true }: { image?: boolean } = {}
): OpenGraph {
  const { images, ...defaults } = OG_DEFAULTS;
  return {
    type: "website",
    ...defaults,
    ...(image ? { images } : {}),
    ...og,
  } as OpenGraph;
}
