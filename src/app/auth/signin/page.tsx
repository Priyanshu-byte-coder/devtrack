"use client";

import { signIn } from "next-auth/react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "@/components/Link";
import { Github } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import PixelSprite from "@/components/buddy/PixelSprite";
import PixelArt, { type PixelIconName } from "@/components/pixel/PixelArt";
import { isDemoMode } from "@/lib/demo-mode";
import { safeCallbackPath } from "@/lib/safe-callback-url";

/**
 * NextAuth answers a GET to /api/auth/signin/github (our "Sign in" links) by
 * sending people here with `error=github`: the provider id, not a failure.
 */
const PROVIDER_IDS = new Set(["github"]);

/** Maps NextAuth error codes → `auth` translation keys. */
const AUTH_ERROR_KEYS: Record<string, string> = {
  OAuthCallback: "oauthCallbackError",
  OAuthSignin: "oauthSigninError",
  Configuration: "configurationError",
  AccessDenied: "accessDeniedError",
  Verification: "verificationError",
  RateLimit: "rateLimitError",
  RateLimitError: "rateLimitErrorWait",
  Default: "defaultError",
};

/** What signing in unlocks, as arcade pickups. */
const UNLOCKS: Array<{ icon: PixelIconName; key: string }> = [
  { icon: "heart", key: "unlockStreak" },
  { icon: "star", key: "unlockGlobalRank" },
  { icon: "coin", key: "unlockXpLevels" },
  { icon: "gem", key: "unlockReadmeBadges" },
];

function AuthErrorBanner({ error }: { error: string }) {
  const t = useTranslations("auth");
  const errorKey = AUTH_ERROR_KEYS[error] ?? AUTH_ERROR_KEYS.Default;
  return (
    <div
      role="alert"
      aria-live="assertive"
      className="mb-6 w-full border-2 border-[var(--destructive)] bg-[var(--destructive-muted)] px-4 py-3 text-left"
    >
      <p className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--destructive)]">
        {t("gameOverSignInFailed")}
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--destructive)]">
        {t(errorKey)}
      </p>
    </div>
  );
}

/**
 * Shown under `pnpm dev:demo` in place of the GitHub button: demo mode has no
 * OAuth app, so signing in would end on a GitHub 404.
 */
function DemoModeNotice() {
  const t = useTranslations("auth");
  return (
    <div
      role="status"
      className="w-full border-2 border-[var(--accent)] bg-[var(--background)] px-4 py-3 text-left"
    >
      <p className="font-pixel text-[10px] uppercase tracking-[0.14em] text-[var(--accent)]">
        {t("demoModeHeading")}
      </p>
      <p className="mt-1 text-xs leading-5 text-[var(--muted-foreground)]">
        {t("demoModeSignInOff")}
      </p>
      <div className="-m-1 mt-3">
        <Link
          href="/leaderboard"
          className="px-btn w-full justify-center py-3 text-sm"
        >
          {t("demoModeExplore")}
        </Link>
      </div>
    </div>
  );
}

/**
 * Inner component that reads search params — must live inside a Suspense
 * boundary because useSearchParams() opts the subtree out of static rendering.
 */
function SignInContent() {
  const t = useTranslations("auth");
  const searchParams = useSearchParams();
  const rawError = searchParams.get("error");
  const error = rawError && !PROVIDER_IDS.has(rawError) ? rawError : null;
  const [starting, setStarting] = useState(false);

  // Clear the ?error= param from the URL immediately after reading it so
  // that refreshing the page or navigating back doesn't show a stale error
  // from a previous sign-in attempt.
  useEffect(() => {
    if (rawError && typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.delete("error");
      window.history.replaceState({}, "", url.toString());
    }
  }, [rawError]);

  const start = async () => {
    setStarting(true);
    try {
      const res = await signIn("github", {
        // Back to the page that sent them here (/wrapped, a claim link…).
        callbackUrl: safeCallbackPath(
          searchParams.get("callbackUrl"),
          window.location.origin
        ),
        redirect: false,
      });

      if (res?.error) {
        toast.error(t(AUTH_ERROR_KEYS[res.error] ?? AUTH_ERROR_KEYS.Default));
        setStarting(false);
        return;
      }

      if (res?.url) {
        const url = new URL(res.url, window.location.origin);
        // NextAuth redirects to ?csrf=true or back to the signin page if environment mismatch occurs
        if (
          url.searchParams.get("csrf") === "true" ||
          url.pathname === "/auth/signin"
        ) {
          toast.error(t("csrfMismatchError"), { duration: 10000 });
          setStarting(false);
        } else {
          window.location.assign(res.url);
        }
      }
    } catch {
      toast.error(t("unexpectedSignInError"));
      setStarting(false);
    }
  };

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[var(--background)] px-4 py-10">
      <div aria-hidden="true" className="px-grid-bg absolute inset-0" />

      <div className="relative w-full max-w-md">
        <Link
          href="/"
          className="mb-4 inline-block font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)] hover:text-[var(--accent)]"
        >
          ◀ {t("backToHome")}
        </Link>

        <div className="px-frame relative bg-[var(--card)] px-6 pb-8 pt-6 text-center sm:px-9">
          <div className="flex items-center justify-between font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
            <span>
              <span className="text-[var(--accent)]">▲</span> DevTrack
            </span>
            <span>{t("creditsFreePlay")}</span>
          </div>

          <div className="mt-8 flex justify-center">
            <span className="buddy-bob block">
              <PixelSprite frame="idle" scale={5} />
            </span>
          </div>

          <p className="mt-5 font-pixel text-[11px] uppercase tracking-[0.22em] text-[var(--accent)]">
            {t("playerOne")}
          </p>
          <h1 className="mt-2 font-pixel text-[clamp(1.9rem,7vw,2.5rem)] uppercase leading-none text-[var(--card-foreground)]">
            <span className="sr-only">{t("srSignInTitle")} </span>
            {t("pressStart")}
          </h1>
          <p className="mx-auto mt-4 max-w-xs text-sm leading-6 text-[var(--muted-foreground)]">
            {t("signInSubtitle")}
          </p>

          <div className="mt-7">
            {/* In demo mode the notice replaces the ?error= banner too: it
                already says why sign-in fails (no OAuth app). */}
            {isDemoMode() ? (
              <DemoModeNotice />
            ) : (
              <>
                {error && <AuthErrorBanner error={error} />}
                <div className="-m-1">
                  <button
                    type="button"
                    onClick={start}
                    disabled={starting}
                    aria-label={t("signInWithGitHub")}
                    className="px-btn w-full justify-center py-3.5 text-sm disabled:cursor-wait disabled:opacity-80"
                  >
                    <Github className="h-4 w-4" aria-hidden="true" />
                    {starting ? t("loading") : t("continueWithGithub")}
                  </button>
                </div>
                <p
                  aria-hidden="true"
                  className={`mt-3 font-pixel text-[10px] uppercase tracking-[0.2em] text-[var(--muted-foreground)] ${starting ? "" : "px-blink"}`}
                >
                  {starting ? t("connectingToGithub") : t("insertCoin")}
                </p>
                <p className="mt-3 text-[11px] leading-5 text-[var(--muted-foreground)]">
                  {t("agreePrefix")}{" "}
                  <Link
                    href="/terms"
                    className="text-[var(--accent)] hover:underline"
                  >
                    {t("termsOfService")}
                  </Link>{" "}
                  {t("and")}{" "}
                  <Link
                    href="/privacy-policy"
                    className="text-[var(--accent)] hover:underline"
                  >
                    {t("privacyPolicy")}
                  </Link>
                  .
                </p>
              </>
            )}
          </div>

          <div className="mt-8 border-t-2 border-dashed border-[var(--border)] pt-5">
            <p className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--muted-foreground)]">
              {t("unlocksHeading")}
            </p>
            <ul className="mt-3 grid grid-cols-2 gap-2 text-left sm:grid-cols-4 sm:text-center">
              {UNLOCKS.map((item) => (
                <li
                  key={item.key}
                  className="flex items-center gap-2 bg-[var(--control)] px-2 py-2 sm:flex-col sm:gap-1.5"
                >
                  <PixelArt icon={item.icon} scale={2} />
                  <span className="text-[11px] leading-tight text-[var(--card-foreground)]">
                    {t(item.key)}
                  </span>
                </li>
              ))}
            </ul>
          </div>

          <section
            aria-labelledby="how-signin-works"
            className="mt-6 border-2 border-[var(--border)] bg-[var(--background)] p-4 text-left"
          >
            <h2
              id="how-signin-works"
              className="font-pixel text-[10px] uppercase tracking-[0.16em] text-[var(--card-foreground)]"
            >
              {t("howSignInWorks")}
            </h2>
            <ul className="mt-2 list-disc space-y-1 pl-4 text-[11px] leading-5 text-[var(--muted-foreground)]">
              <li>
                {t("howBullet1Before")} <strong>github.com</strong>
                {t("howBullet1After")}
              </li>
              <li>{t("howBullet2")}</li>
              <li>{t("howBullet3")}</li>
              <li>
                {t("howBullet4Prefix")}{" "}
                <a
                  href="https://github.com/Priyanshu-byte-coder/devtrack"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[var(--accent)] hover:underline"
                >
                  {t("readTheCode")}
                </a>
                .
              </li>
            </ul>
          </section>
        </div>
      </div>
    </main>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInContent />
    </Suspense>
  );
}
