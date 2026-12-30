import { headers } from "next/headers";
import type { Metadata, Viewport } from "next";
import {
  Chakra_Petch,
  Inter,
  Jersey_10,
  JetBrains_Mono,
  Silkscreen,
  Syne,
} from "next/font/google";
import AppNavbar from "@/components/AppNavbar";
import Footer from "@/components/Footer";
import ClarityScript from "@/components/analytics/ClarityScript";
import DeferredVercelMetrics from "@/components/DeferredVercelMetrics";
import Providers from "./providers";
import OfflineBanner from "@/components/OfflineBanner";
import "./globals.css";
import "./new-design.css";
import { Toaster } from "sonner";
import { NextIntlClientProvider } from "next-intl";
import { getLocaleDirection } from "@/i18n/config";
import { getRequestLocale } from "@/i18n/locale";
import {
  SHELL_NAMESPACES,
  getMessagesForLocale,
  pickMessages,
} from "@/i18n/messages";
import { OG_DEFAULTS } from "@/lib/seo/metadata";

const inter = Inter({ subsets: ["latin"], display: "swap" });
const syne = Syne({
  subsets: ["latin"],
  variable: "--font-syne",
  weight: ["700", "800"],
  display: "swap",
  preload: false,
});
const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  weight: ["400", "500", "600", "700"],
  display: "optional",
  preload: false,
});

// The arcade display face: headings, HUD labels and scores. Never body text.
// Its fallback is "Pixel Fallback" in globals.css, not the generated one: that
// is Arial at 150%, about 40% too wide for this uppercase text,
// so the hero re-wrapped when the font arrived and the page jumped.
const pixel = Silkscreen({
  subsets: ["latin"],
  variable: "--font-pixel",
  weight: ["400", "700"],
  display: "swap",
  adjustFontFallback: false,
  fallback: ["Pixel Fallback", "ui-monospace", "monospace"],
});

// The new design's two faces (new-design.css): Jersey 10 for anything big,
// Chakra Petch for text. Only redesigned pages use them, so they aren't
// preloaded everywhere.
const game = Jersey_10({
  subsets: ["latin"],
  variable: "--font-game",
  weight: "400",
  display: "swap",
  preload: false,
});
const body = Chakra_Petch({
  subsets: ["latin"],
  variable: "--font-body",
  weight: ["500", "600"],
  display: "swap",
  preload: false,
});

export const metadata: Metadata = {
  metadataBase: new URL(
    process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live"
  ),
  title: {
    // Leads with the words people search for: Google weighs the title most.
    default: "DevTrack: GitHub Activity Tracker & Developer Leaderboard",
    template: "%s · DevTrack",
  },
  description:
    "Free GitHub activity tracker. Turn your commits, pull requests and coding streak into a score, and see where you rank on a global developer leaderboard. Open source.",
  applicationName: "DevTrack",
  // Search engine ownership checks. Google is verified by DNS (domain
  // property) and by public/google*.html (URL-prefix property).
  verification: { yandex: "cf0315371c223923" },
  // Lets Google show large image previews and full-length snippets. Pages
  // that set their own `robots` (noindex) replace this.
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-image-preview": "large",
      "max-snippet": -1,
      "max-video-preview": -1,
    },
  },
  openGraph: { type: "website", ...OG_DEFAULTS },
  // No images here: Next copies them from openGraph, so a page with its own
  // card (profiles, duels) gets that card on X too.
  twitter: {
    card: "summary_large_image",
  },

  manifest: "/manifest.json",

  icons: {
    // Bit, drawn by scripts/generate-icons.mjs. The SVG stays crisp at any
    // size; the .ico is for browsers that don't take SVG icons.
    icon: [
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon.ico", sizes: "16x16 32x32 48x48" },
    ],
    shortcut: "/favicon.ico",
    apple: "/apple-touch-icon.png",
  },

  appleWebApp: {
    capable: true,
    title: "DevTrack",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f6f8fc" },
    { media: "(prefers-color-scheme: dark)", color: "#050816" },
  ],
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const locale = await getRequestLocale();
  // Only what the shell needs; routes add their own with <IntlScope>.
  const messages = pickMessages(
    await getMessagesForLocale(locale),
    SHELL_NAMESPACES
  );

  return (
    <html
      lang={locale}
      dir={getLocaleDirection(locale)}
      suppressHydrationWarning
    >
      <head>
        <meta name="mobile-web-app-capable" content="yes" />
        {/* Scroll entrances start hidden and are revealed by JS; without JS, show them. */}
        <noscript
          dangerouslySetInnerHTML={{
            __html:
              "<style>[data-reveal]{opacity:1!important;transform:none!important}</style>",
          }}
        />
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{
            __html: `
              (function() {
                try {
                  const legacy = { 'classic-dark': 'arcade', 'nordic-frost': 'arcade', 'modern-light-blue': 'daylight', 'cyberpunk-matrix': 'terminal' };
                  const stored = localStorage.getItem('theme');
                  const validThemes = ['arcade', 'daylight', 'terminal', 'synthwave'];
                  let theme = validThemes.includes(stored || '') ? stored : legacy[stored] || null;

                  if (!theme) {
                    const systemPrefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
                    theme = systemPrefersDark ? 'arcade' : 'daylight';
                  }

                  const isDark = theme !== 'daylight';

                  document.documentElement.dataset.theme = theme;
                  document.documentElement.classList.toggle('dark', isDark);
                  document.documentElement.style.colorScheme = isDark ? 'dark' : 'light';
                } catch (e) {}
                // Whether the landing page gets its 3D stage (LandingStage.tsx).
                // Decided here, before first paint, because the page is laid
                // out differently without it.
                if (
                  !navigator.webdriver &&
                  !(navigator.connection && navigator.connection.saveData) &&
                  window.WebGL2RenderingContext
                ) {
                  document.documentElement.classList.add('stage-on');
                }
              })();
            `,
          }}
        />
      </head>

      <body
        className={`${inter.className} ${syne.variable} ${jetbrains.variable} ${pixel.variable} ${game.variable} ${body.variable} min-h-screen bg-[var(--background)] text-[var(--foreground)]`}
      >
        <a
          href="#main-content"
          className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-[var(--accent)] focus:px-4 focus:py-2 focus:text-[var(--accent-foreground)] focus:shadow-lg focus:outline-none focus:ring-2 focus:ring-[var(--accent)]"
        >
          Skip to main content
        </a>
        <OfflineBanner />

        <div className="flex min-h-screen flex-col">
          <div className="flex-1">
            <NextIntlClientProvider locale={locale} messages={messages}>
              <Providers>
                <AppNavbar />
                {/* At least a screen tall, so the footer starts below the
                    fold: streamed content replacing a shorter skeleton
                    then can't shove a visible footer down (layout shift). */}
                <div
                  id="main-content"
                  tabIndex={-1}
                  className="min-h-[100svh] outline-none"
                >
                  {children}
                </div>
                <Footer />
              </Providers>
            </NextIntlClientProvider>
          </div>

          <Toaster richColors position="top-right" />
        </div>
        <ClarityScript nonce={nonce} />
        <DeferredVercelMetrics
          enabled={
            process.env.VERCEL === "1" ||
            process.env.NEXT_PUBLIC_VERCEL_ANALYTICS_ENABLED === "true"
          }
        />
      </body>
    </html>
  );
}
