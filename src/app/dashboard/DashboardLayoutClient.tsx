"use client";

import { useSession, signOut } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ReactNode } from "react";
import AppShell from "@/components/shell/AppShell";
import { signInHref } from "@/lib/sign-in-href";
import { formatDate } from "@/lib/date-utils";

/** Sign in again, then back to the page that was open. */
function signInAgainHref() {
  const { pathname, search, hash } = window.location;
  return signInHref(`${pathname}${search}${hash}`);
}

/**
 * Only a successful, empty session response proves the user is signed out.
 * A failed or slow session check must not end a valid session.
 */
async function hasActiveSession(fetcher: typeof window.fetch) {
  try {
    const response = await fetcher("/api/auth/session", { cache: "no-store" });
    if (!response.ok) return true;

    const session = await response.json();
    return Boolean(session?.user || session?.githubId);
  } catch {
    return true;
  }
}

function TokenRevokedBanner({
  onReauthenticate,
}: {
  onReauthenticate: () => void;
}) {
  const t = useTranslations("dashboard.layoutBanners");

  return (
    <div
      role="alert"
      className="fixed inset-x-0 top-0 z-[60] flex flex-wrap items-center justify-between gap-4 bg-[var(--c-red)] px-[var(--pad)] py-3 text-[17px] font-semibold text-[#05070f]"
    >
      <p>{t("tokenRevokedMessage")}</p>
      <button
        type="button"
        onClick={onReauthenticate}
        className="nd-btn nd-btn-alt"
      >
        {t("reauthenticate")}
      </button>
    </div>
  );
}

export default function DashboardLayoutClient({
  children,
  loading,
}: {
  children: ReactNode;
  /** Fills the screen until the session is known. */
  loading: ReactNode;
}) {
  const router = useRouter();
  const t = useTranslations("dashboard.layoutBanners");
  const locale = useLocale();
  // The dashboard page redirects signed-out visitors on the server. Client-side
  // "unauthenticated" can also mean a session request failed under load, so it
  // is not treated as a sign-out here; confirmed expiry is handled on 401 below.
  const { data: session, status } = useSession();

  const [showTokenBanner, setShowTokenBanner] = useState(false);

  // Several requests can find the session expired at once. Only the first one
  // signs out and navigates: a later one could already be on the sign-in page.
  const leaving = useRef(false);
  const signInAgain = useCallback(
    async (href: string) => {
      leaving.current = true;
      try {
        await signOut({ redirect: false });
        router.push(href);
      } catch (error) {
        leaving.current = false;
        throw error;
      }
    },
    [router]
  );

  useEffect(() => {
    if (session?.error === "TokenRevoked") {
      setShowTokenBanner(true);
    }
  }, [session?.error]);

  useEffect(() => {
    const originalFetch = window.fetch;

    window.fetch = async (...args) => {
      const response = await originalFetch(...args);

      if (response.status === 429) {
        const clonedResponse = response.clone();

        try {
          const data = await clonedResponse.json();

          if (data?.error === "GITHUB_RATE_LIMITED") {
            const resetAt = data.rateLimit?.resetAt
              ? formatDate(data.rateLimit.resetAt, locale, {
                  day: "numeric",
                  month: "short",
                  hour: "numeric",
                  minute: "2-digit",
                })
              : null;

            toast.error(t("rateLimitTitle"), {
              description: resetAt
                ? t("rateLimitResetDescription", { resetAt })
                : t("rateLimitRetryDescription"),
            });
          }
        } catch {
          // Ignore non-JSON 429 responses.
        }

        return response;
      }

      if (response.status === 401) {
        const cloned = response.clone();
        // Read now: the page can change while the checks below run.
        const href = signInAgainHref();
        const sessionStillActive = await hasActiveSession(originalFetch);

        if (!sessionStillActive && !leaving.current) {
          toast.error(t("sessionExpired"));
          await signInAgain(href);
        }

        return cloned;
      }

      return response;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, [locale, signInAgain, t]);

  const handleReauthenticate = async () => {
    setShowTokenBanner(false);
    if (!leaving.current) await signInAgain(signInAgainHref());
  };

  if (status === "loading") return loading;

  return (
    <>
      {showTokenBanner && (
        <TokenRevokedBanner onReauthenticate={handleReauthenticate} />
      )}
      <AppShell>{children}</AppShell>
    </>
  );
}
