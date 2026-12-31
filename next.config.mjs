import withPWAInit from "@ducanh2912/next-pwa";
import { withSentryConfig } from "@sentry/nextjs/config";
import createNextIntlPlugin from "next-intl/plugin";

const withNextIntl = createNextIntlPlugin("./src/i18n/request.ts");

const withPWA = withPWAInit({
  dest: "public",
  disable: process.env.NODE_ENV === "development",
  // OfflineBanner registers /sw.js itself (with error handling). The plugin's
  // workbox-window auto-registration assumed register() always returns a
  // registration and threw an unhandled TypeError when it did not.
  register: false,
  reloadOnOnline: false,
  fallbacks: {
    document: "/offline.html",
  },
  customWorkerSrc: "src/service-worker",
  publicExcludes: [
    "!noprecache/**/*",
    "!assets/**/*",
    // Pictures for share cards and mails, drawn on the server.
    "!og/**/*",
    "!email/**/*",
    "!openapi.yaml",
    "!*.txt",
  ],
  cacheOnFrontEndNav: false,
  aggressiveFrontEndNavCaching: false,
  cacheStartUrl: false,
  dynamicStartUrl: false,
  workboxOptions: {
    // Precache only the public files (offline page, icons). Build chunks were
    // precached too, so every first visit downloaded all ~240 of them, server
    // route code included: ~1.2 MB and 30 s of background traffic. Chunks a
    // page actually uses are cached at runtime instead (devtrack-static-v2).
    exclude: [/./],
    skipWaiting: true,
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        urlPattern: ({ url }) => url.pathname.startsWith("/api/"),
        handler: "NetworkOnly",
      },
      {
        urlPattern: ({ request }) => request.mode === "navigate",
        handler: "NetworkOnly",
        options: {}, // The plugin attaches the public fallback only to routes with options.
      },
      {
        urlPattern: ({ url }) =>
          url.origin === self.location.origin &&
          url.pathname.startsWith("/_next/static/"),
        handler: "CacheFirst",
        options: {
          cacheName: "devtrack-static-v2",
          expiration: { maxEntries: 160, maxAgeSeconds: 86400 },
        },
      },
      {
        urlPattern: /^https:\/\/fonts\.(?:gstatic|googleapis)\.com\//,
        handler: "CacheFirst",
        options: {
          cacheName: "devtrack-fonts-v2",
          expiration: { maxEntries: 16, maxAgeSeconds: 86400 },
        },
      },
    ],
  },
});

/** The one public host, e.g. devtrack.live. */
const CANONICAL_HOST = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live")
      .host;
  } catch {
    return "devtrack.live";
  }
})();

/** Escapes every regex metacharacter, backslash included. */
const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * www.devtrack.live answered 200 with a full copy of the site, so links and
 * crawling were split across two hosts. It now reaches the apex in one 308
 * hop, path and query kept. Runs before public files, so robots.txt and
 * sitemap.xml redirect too. (The Vercel dashboard can do the same per
 * domain; this keeps it true on any host.) The host `value` is a regex.
 */
const wwwRedirect = CANONICAL_HOST.startsWith("www.")
  ? []
  : [
      {
        source: "/:path*",
        has: [
          {
            type: "host",
            value: escapeRegExp(`www.${CANONICAL_HOST}`),
          },
        ],
        destination: `https://${CANONICAL_HOST}/:path*`,
        permanent: true,
      },
    ];

/** @type {import("next").NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  output: "standalone",
  // Share cards read their fonts and pictures from disk (lib/og/card-files.ts).
  outputFileTracingIncludes: {
    "/**/opengraph-image*": ["./public/fonts/*.ttf", "./public/og/art/*.png"],
    "/api/badge/card/**": ["./public/fonts/*.ttf", "./public/og/art/*.png"],
    "/api/user/card/**": ["./public/fonts/*.ttf", "./public/og/art/*.png"],
  },
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "avatars.githubusercontent.com",
      },
      {
        protocol: "https",
        hostname: "github.githubassets.com",
      },
      {
        protocol: "https",
        hostname: "via.placeholder.com",
      },
      {
        protocol: "https",
        hostname: "images.unsplash.com",
      },
    ],
  },
  // Signed-in tools moved under /dashboard so they share the app shell.
  // Query strings are carried over automatically.
  async redirects() {
    return [
      ...wwwRedirect,
      {
        source: "/settings",
        destination: "/dashboard/settings",
        permanent: true,
      },
      { source: "/friend-compare", destination: "/compare", permanent: true },
      // The social pages were retired; old links land on the dashboard.
      { source: "/rooms/:path*", destination: "/dashboard", permanent: false },
      {
        source: "/dashboard/:page(community|friends|rooms)/:path*",
        destination: "/dashboard",
        permanent: false,
      },
      {
        source: "/project-tutor",
        destination: "/dashboard/project-tutor",
        permanent: true,
      },
      {
        source: "/profile-card",
        destination: "/dashboard/settings",
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          { key: "X-DNS-Prefetch-Control", value: "on" },
          {
            // OWASP recommends a minimum of 2 years (63,072,000 seconds).
            // preload submits the domain to the browser HSTS preload lists,
            // so even a first HTTP visit is intercepted before it leaves the device.
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "X-XSS-Protection", value: "1; mode=block" },
        ],
      },
    ];
  },
};

export default withSentryConfig(withNextIntl(withPWA(nextConfig)), {
  org: "devtrack-v5",
  project: "devtrack",
  // Source maps upload only when SENTRY_AUTH_TOKEN is set (production builds).
  authToken: process.env.SENTRY_AUTH_TOKEN,
  widenClientFileUpload: true,
  // Sentry's own debug messages, and replay of shadow DOM and iframes, which
  // DevTrack's pages don't record.
  bundleSizeOptimizations: {
    excludeDebugStatements: true,
    excludeReplayIframe: true,
    excludeReplayShadowDom: true,
  },
  silent: !process.env.CI,
});
