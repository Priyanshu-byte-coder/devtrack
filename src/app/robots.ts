import { MetadataRoute } from "next";

const BASE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live";

/**
 * Signed-in and per-visitor pages: nothing indexable, and each crawl is a
 * render billed as Active CPU. "/dashboard" has no trailing slash so the
 * bare URL, which sends signed-out visitors to sign in, is covered too. /claim and ?vs= duels sit
 * behind a link on every profile; crawling them rendered a page per
 * profile for nothing indexable.
 */
const PRIVATE_PATHS = [
  "/api/",
  "/dashboard",
  "/admin",
  "/auth/",
  "/login-required",
  "/claim",
  "/compare?vs=",
];

/** Cards people made for themselves: link previews and image search load them. */
const PUBLIC_PATHS = ["/", "/api/badge/card/"];

/**
 * AI search and answer engines, named so DevTrack can be found and cited in
 * ChatGPT, Claude, Perplexity, Gemini and Apple Intelligence answers. The
 * trade-off: pages they read may also be used by those products. A crawler
 * obeys only the most specific group that names it, so this group repeats
 * the private paths instead of inheriting them from "*".
 */
const AI_CRAWLERS = [
  "GPTBot",
  "OAI-SearchBot",
  "ChatGPT-User",
  "ClaudeBot",
  "Claude-SearchBot",
  "Claude-User",
  "PerplexityBot",
  "Perplexity-User",
  "Google-Extended",
  "Applebot-Extended",
];

/**
 * SEO-tool and data-mining crawlers. They bring no visitors, only sweep every
 * profile, and each page they miss in the CDN cache is a render billed as
 * Active CPU. Search engines and AI search assistants stay allowed.
 */
const BLOCKED_CRAWLERS = [
  "AhrefsBot",
  "SemrushBot",
  "MJ12bot",
  "DotBot",
  "PetalBot",
  "Bytespider",
  "DataForSeoBot",
  "BLEXBot",
  "serpstatbot",
  "Barkrowler",
  "SeekportBot",
  "MegaIndex.ru",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: "*", allow: PUBLIC_PATHS, disallow: PRIVATE_PATHS },
      { userAgent: AI_CRAWLERS, allow: PUBLIC_PATHS, disallow: PRIVATE_PATHS },
      { userAgent: BLOCKED_CRAWLERS, disallow: "/" },
    ],
    sitemap: `${BASE_URL}/sitemap.xml`,
  };
}
