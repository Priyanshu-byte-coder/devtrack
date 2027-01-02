"use client";

import { signIn, useSession } from "next-auth/react";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "@/components/Link";
import { Github } from "lucide-react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import PageHero from "@/components/nd/PageHero";
import GateStage from "@/components/signin/GateStage";
import { setDoor } from "@/components/signin/door";
import { signInReason } from "@/components/signin/reason";
import { PERMISSIONS } from "@/content/permissions";
import { isDemoMode } from "@/lib/demo-mode";
import { isRecentSignIn } from "@/lib/admin/access";
import { safeCallbackPath } from "@/lib/safe-callback-url";
import "@/components/signin/signin.css";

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

/** What signing in unlocks, each in its own colour. */
const UNLOCKS = [
  { key: "unlockStreak", color: "var(--c-orange)" },
  { key: "unlockGlobalRank", color: "var(--c-gold)" },
  { key: "unlockXpLevels", color: "var(--c-purple)" },
  { key: "unlockReadmeBadges", color: "var(--c-cyan)" },
];

/** The colour of each permission's name. */
const PERMISSION_COLORS = [
  "var(--c-green)",
  "var(--c-purple)",
  "var(--c-cyan)",
  "var(--c-gold)",
  "var(--c-orange)",
];

function AuthErrorBanner({ error }: { error: string }) {
  const t = useTranslations("auth");
  // NextAuth's code for pressing Cancel on GitHub, which is not an error.
  if (error === "Callback") {
    return (
      <div role="status" className="si-note" data-calm>
        <b>{t("notFinishedHeading")}</b>
        <p>{t("callbackError")}</p>
        <Link href="/leaderboard" className="nd-link">
          {t("lookAround")}
        </Link>
      </div>
    );
  }
  const errorKey = AUTH_ERROR_KEYS[error] ?? AUTH_ERROR_KEYS.Default;
  return (
    <div role="alert" aria-live="assertive" className="si-note" data-error>
      <b>{t("gameOverSignInFailed")}</b>
      <p>{t(errorKey)}</p>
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
    <div role="status" className="si-note">
      <b>{t("demoModeHeading")}</b>
      <p>{t("demoModeSignInOff")}</p>
      <Link href="/leaderboard" className="nd-btn">
        {t("demoModeExplore")}
      </Link>
    </div>
  );
}

/** What each permission on GitHub's page is for, before they get there. */
function Permissions() {
  const t = useTranslations("auth");
  return (
    <section aria-labelledby="permissions" className="si-asks">
      <h2 id="permissions" className="nd-h3">
        {t("permissionsHeading")}
      </h2>
      <dl>
        {PERMISSIONS.map(({ id }, i) => (
          <div key={id}>
            <dt
              style={{
                color: `oklch(from ${PERMISSION_COLORS[i]} min(l, var(--text-l)) c h)`,
              }}
            >
              {t(`permissions.${id}.name`)}
            </dt>
            <dd>{t(`permissions.${id}.use`)}</dd>
          </div>
        ))}
      </dl>
      <p>{t("readOnlyNote")}</p>
    </section>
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
  // Kept from the first render: cleaning the URL below also empties
  // searchParams, and the message has to stay up to be read.
  const [error] = useState(
    rawError && !PROVIDER_IDS.has(rawError) ? rawError : null
  );
  const [starting, setStarting] = useState(false);
  const { data: session } = useSession();
  // A session whose GitHub access was revoked has to sign in again.
  const signedInAs =
    session && session.error !== "TokenRevoked" ? session.githubLogin : null;

  // NextAuth sends people back with a full URL, which only counts on the
  // site's real address: known once this runs in the browser.
  const [origin, setOrigin] = useState("http://localhost");
  useEffect(() => setOrigin(window.location.origin), []);
  const returnTo = safeCallbackPath(searchParams.get("callbackUrl"), origin);
  // /admin wants a recent sign-in: continuing would lead straight back here.
  const login =
    /^\/admin(\/|\?|$)/.test(returnTo) && !isRecentSignIn(session?.signedInAt)
      ? null
      : signedInAs;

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

  const stop = () => {
    setStarting(false);
    setDoor("ajar");
  };

  const start = async () => {
    setStarting(true);
    setDoor("open");
    try {
      const res = await signIn("github", {
        // Back to the page that sent them here (/wrapped, a claim link…).
        callbackUrl: returnTo,
        redirect: false,
      });

      if (res?.error) {
        toast.error(t(AUTH_ERROR_KEYS[res.error] ?? AUTH_ERROR_KEYS.Default));
        stop();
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
          stop();
        } else {
          window.location.assign(res.url);
        }
      }
    } catch {
      toast.error(t("unexpectedSignInError"));
      stop();
    }
  };

  /** The gate opens a little for whoever reaches for a button. */
  const door = {
    onPointerEnter: () => setDoor("near"),
    onPointerLeave: () => !starting && setDoor("ajar"),
    onFocus: () => setDoor("near"),
    onBlur: () => !starting && setDoor("ajar"),
  };

  return (
    <main className="nd-frame">
      <PageHero
        className="si-hero"
        stage={<GateStage />}
        title={
          <>
            <span className="sr-only">{t("srSignInTitle")} </span>
            {t("pressStart")}
          </>
        }
      >
        {/* In demo mode the notice replaces the ?error= banner too: it
            already says why sign-in fails (no OAuth app). */}
        {isDemoMode() ? (
          <>
            <DemoModeNotice />
            <p>{t("signInSubtitle")}</p>
          </>
        ) : (
          <>
            {error && <AuthErrorBanner error={error} />}
            <p className="si-why">{t(signInReason(returnTo))}</p>
            {login && (
              <Link
                href={returnTo}
                prefetch={false}
                className="nd-btn si-go"
                {...door}
              >
                {t("continueAs", { login })}
              </Link>
            )}
            <button
              type="button"
              onClick={start}
              {...door}
              disabled={starting}
              aria-label={login ? undefined : t("signInWithGitHub")}
              className={login ? "nd-btn nd-btn-alt" : "nd-btn si-go"}
            >
              <Github aria-hidden="true" />
              {starting
                ? t("connectingToGithub")
                : t(login ? "signInAgain" : "continueWithGithub")}
            </button>
            <p className="si-terms">
              {t("agreePrefix")}{" "}
              <Link href="/terms" className="nd-link">
                {t("termsOfService")}
              </Link>{" "}
              {t("and")}{" "}
              <Link href="/privacy-policy" className="nd-link">
                {t("privacyPolicy")}
              </Link>
              .
            </p>
            <Permissions />
          </>
        )}
      </PageHero>

      <section aria-labelledby="unlocks" className="si-unlocks">
        <h2 id="unlocks" className="nd-h2">
          {t("unlocksHeading")}
        </h2>
        <ul className="nd-bleed">
          {UNLOCKS.map((item) => (
            <li key={item.key} style={{ background: item.color }}>
              {t(item.key)}
            </li>
          ))}
        </ul>
      </section>

      <section aria-labelledby="how-signin-works" className="nd-section">
        <h2 id="how-signin-works" className="nd-h2">
          {t("howSignInWorks")}
        </h2>
        <ol className="si-how">
          <li>
            <div>
              {t("howBullet1Before")} <strong>github.com</strong>
              {t("howBullet1After")}
            </div>
          </li>
          <li>
            <div>{t("howBullet2")}</div>
          </li>
          <li>
            <div>{t("howBullet3")}</div>
          </li>
          <li>
            <div>
              {t("howBullet4Prefix")}{" "}
              <a
                href="https://github.com/Priyanshu-byte-coder/devtrack"
                target="_blank"
                rel="noopener noreferrer"
                className="nd-link"
              >
                {t("readTheCode")}
              </a>
              .
            </div>
          </li>
        </ol>
        <Link href="/" className="nd-btn nd-btn-alt mt-10">
          {t("backToHome")}
        </Link>
      </section>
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
