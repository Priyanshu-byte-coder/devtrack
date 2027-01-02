import { headers } from "next/headers";
import type { Metadata, Viewport } from "next";
import type { CSSProperties } from "react";
import {
  Chakra_Petch,
  Jersey_10,
  JetBrains_Mono,
  Mukta,
  Teko,
} from "next/font/google";
import AppNavbar from "@/components/AppNavbar";
import Footer from "@/components/Footer";
import ClarityScript from "@/components/analytics/ClarityScript";
import DeferredVercelMetrics from "@/components/DeferredVercelMetrics";
import Providers from "./providers";
import OfflineBanner from "@/components/OfflineBanner";
import "./globals.css";
import "./new-design.css";
import "@/components/nd/kit.css";
import "@/components/shell/overlays.css";
import RestoreTheme from "@/components/theme/RestoreTheme";
import Toasts from "@/components/shell/Toasts";
import { NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { getLocaleDirection } from "@/i18n/config";
import { getRequestLocale } from "@/i18n/locale";
import {
  SHELL_NAMESPACES,
  getMessagesForLocale,
  pickMessages,
} from "@/i18n/messages";
import { TOUCH_SCRIPT } from "@/lib/acquisition";
import { OG_DEFAULTS } from "@/lib/seo/metadata";

const jetbrains = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-jetbrains",
  weight: ["400", "500", "600", "700"],
  display: "optional",
  preload: false,
  // Next's own fallback is a resized Arial: code would lose its columns.
  adjustFontFallback: false,
  fallback: ["ui-monospace", "Menlo", "Consolas", "monospace"],
});

// The site's two faces (new-design.css): Jersey 10 for anything big,
// Chakra Petch for text. Every page opens with both, so they are preloaded.
const game = Jersey_10({
  subsets: ["latin"],
  variable: "--font-game",
  weight: "400",
  display: "swap",
});
const body = Chakra_Petch({
  subsets: ["latin"],
  variable: "--font-body",
  weight: ["500", "600"],
  display: "swap",
});

// The same pair for Hindi, which neither of them has letters for. Only a page
// in Hindi names these, so nobody else downloads them.
const gameHindi = Teko({
  subsets: ["devanagari"],
  weight: "600",
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});
const bodyHindi = Mukta({
  subsets: ["devanagari"],
  weight: ["500", "600"],
  display: "swap",
  preload: false,
  adjustFontFallback: false,
});
const HINDI_FONTS = {
  "--font-game": `${game.style.fontFamily}, ${gameHindi.style.fontFamily}`,
  "--font-body": `${body.style.fontFamily}, ${bodyHindi.style.fontFamily}`,
} as CSSProperties;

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
  themeColor: "#020204",
  colorScheme: "dark light",
};

export default async function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  const locale = await getRequestLocale();
  const t = await getTranslations({ locale, namespace: "common" });
  // Only what the shell needs; routes add their own with <IntlScope>.
  const messages = pickMessages(
    await getMessagesForLocale(locale),
    SHELL_NAMESPACES
  );

  return (
    <html
      lang={locale}
      dir={getLocaleDirection(locale)}
      // Night, until the script below finds that this visitor chose day.
      data-theme="dark"
      className="dark"
      // For the loading tags drawn in CSS (.dash-wait).
      style={{
        ["--wait-word" as string]: JSON.stringify(
          t("loading").replace(/[.…\s]+$/, "")
        ),
      }}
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
                var root = document.documentElement;
                try {
                  // The last two are what the light themes used to be called.
                  if (/^(light|daylight|modern-light-blue)$/.test(localStorage.getItem('theme'))) {
                    root.dataset.theme = 'light';
                    root.classList.remove('dark');
                    addEventListener('DOMContentLoaded', function() {
                      var meta = document.querySelector('meta[name="theme-color"]');
                      if (meta) meta.content = '#eaf4ff';
                    });
                  }
                } catch (e) {}

                // Whether pages get their 3D stage (LandingStage, PropStage).
                // Decided here, before first paint, because the page is laid
                // out differently without it.
                if (
                  !navigator.webdriver &&
                  !(navigator.connection && navigator.connection.saveData) &&
                  window.WebGL2RenderingContext
                ) {
                  root.classList.add('stage-on');
                }
              })();
            `,
          }}
        />
        {/* Before hydration: a quick tap on "Sign in" leaves this page. */}
        <script
          nonce={nonce}
          dangerouslySetInnerHTML={{ __html: TOUCH_SCRIPT }}
        />
      </head>

      <body
        className={`nd ${jetbrains.variable} ${game.variable} ${body.variable} min-h-screen bg-[var(--background)] text-[var(--foreground)]`}
        style={locale === "hi" ? HINDI_FONTS : undefined}
      >
        <RestoreTheme />
        <a href="#main-content" className="skip-link nd-btn">
          {t("skipToContent")}
        </a>

        <div className="flex min-h-screen flex-col">
          <div className="flex-1">
            <NextIntlClientProvider locale={locale} messages={messages}>
              <OfflineBanner />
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

          <Toasts />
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
