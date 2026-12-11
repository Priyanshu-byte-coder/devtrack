/**
 * Structured data (schema.org JSON-LD) for search engines and AI answer engines.
 * Rendered as a data block, so it never executes and CSP `script-src` does not apply.
 */

export const SITE_URL =
  process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live";
export const SITE_NAME = "DevTrack";
export const REPO_URL = "https://github.com/Priyanshu-byte-coder/devtrack";

type JsonLdValue = Record<string, unknown> | Record<string, unknown>[];

/** `<` is escaped so user-controlled strings (bios, names) cannot close the tag. */
export function serializeJsonLd(data: JsonLdValue): string {
  return JSON.stringify(data).replace(/</g, "\\u003c");
}

/**
 * An array is written as one block per item rather than a top-level JSON
 * array. Something built into Safari reads `["@context"]` off each block and
 * throws on arrays (Sentry DEVTRACK-7); search engines accept either form.
 */
export function JsonLd({ data }: { data: JsonLdValue }) {
  const blocks = Array.isArray(data) ? data : [data];
  return (
    <>
      {blocks.map((block, i) => (
        <script
          key={i}
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: serializeJsonLd(block) }}
        />
      ))}
    </>
  );
}

export function siteJsonLd() {
  return [
    {
      "@context": "https://schema.org",
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      url: SITE_URL,
      name: SITE_NAME,
      // Hints for Google's site name, so results read "DevTrack".
      alternateName: ["DevTrack Live", "devtrack.live"],
      description:
        "A free GitHub activity tracker and developer leaderboard: track your GitHub activity, keep your streak alive, and see how you rank against developers worldwide.",
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@context": "https://schema.org",
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: SITE_NAME,
      alternateName: ["DevTrack Live", "devtrack.live"],
      url: SITE_URL,
      logo: `${SITE_URL}/android-chrome-512x512.png`,
      description:
        "DevTrack is a free, open-source GitHub activity tracker and global developer leaderboard. It turns commits, pull requests, code reviews and streaks into a 0 to 1000 score with tiers from Bronze to Legend.",
      // Several unrelated products share the name; this tells search and
      // answer engines which DevTrack this is.
      disambiguatingDescription:
        "The open-source GitHub leaderboard and activity tracker at devtrack.live. Not affiliated with TechExcel DevTrack, the DevTrack VS Code extension or other products named DevTrack.",
      sameAs: [REPO_URL],
    },
  ];
}

/** A visible FAQ section's questions, for answer engines. */
export function faqPageJsonLd(items: Array<{ q: string; a: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map(({ q, a }) => ({
      "@type": "Question",
      name: q,
      acceptedAnswer: { "@type": "Answer", text: a },
    })),
  };
}

/** A free tool page (compare, rank check) as an app search engines can describe. */
export function webApplicationJsonLd(app: {
  name: string;
  description: string;
  path: string;
}) {
  return {
    "@context": "https://schema.org",
    "@type": "WebApplication",
    name: app.name,
    description: app.description,
    url: `${SITE_URL}${app.path}`,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    isAccessibleForFree: true,
    isPartOf: { "@id": `${SITE_URL}/#website` },
  };
}

export function softwareApplicationJsonLd() {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SITE_NAME,
    url: SITE_URL,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Web",
    offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
    isAccessibleForFree: true,
    codeRepository: REPO_URL,
  };
}

export function breadcrumbJsonLd(items: Array<{ name: string; path: string }>) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: item.name,
      item: `${SITE_URL}${item.path}`,
    })),
  };
}

/**
 * A hub page (guides, top developer boards) and the pages it lists, so
 * search and answer engines read it as an index of those pages.
 */
export function collectionPageJsonLd(page: {
  name: string;
  description: string;
  path: string;
  items: Array<{ name: string; path: string }>;
}) {
  const url = `${SITE_URL}${page.path}`;
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    "@id": url,
    url,
    name: page.name,
    description: page.description,
    isPartOf: { "@id": `${SITE_URL}/#website` },
    mainEntity: {
      "@type": "ItemList",
      numberOfItems: page.items.length,
      itemListElement: page.items.map((item, i) => ({
        "@type": "ListItem",
        position: i + 1,
        name: item.name,
        url: `${SITE_URL}${item.path}`,
      })),
    },
  };
}

export function profilePageJsonLd(profile: {
  username: string;
  bio: string | null;
  memberSince: string | null;
  topLanguages: Array<{ name: string }>;
}) {
  const url = `${SITE_URL}/u/${profile.username.toLowerCase()}`;
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url,
    ...(profile.memberSince ? { dateCreated: profile.memberSince } : {}),
    mainEntity: {
      "@type": "Person",
      name: profile.username,
      alternateName: profile.username,
      identifier: profile.username,
      url,
      image: `https://avatars.githubusercontent.com/${profile.username}`,
      ...(profile.bio ? { description: profile.bio } : {}),
      sameAs: [`https://github.com/${profile.username}`],
      ...(profile.topLanguages.length
        ? { knowsAbout: profile.topLanguages.slice(0, 5).map((l) => l.name) }
        : {}),
    },
  };
}

export function leaderboardJsonLd(
  entries: Array<{ username: string; rank: number }>
) {
  return {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "DevTrack global developer leaderboard",
    url: `${SITE_URL}/leaderboard`,
    numberOfItems: entries.length,
    itemListElement: entries.map((entry) => ({
      "@type": "ListItem",
      position: entry.rank,
      url: `${SITE_URL}/u/${entry.username.toLowerCase()}`,
      name: entry.username,
    })),
  };
}
