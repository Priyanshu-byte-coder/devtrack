"use client";

import { useSession, signOut } from "next-auth/react";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import type { ReactNode } from "react";
import AppShell from "@/components/shell/AppShell";
import { formatDate } from "@/lib/date-utils";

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
    <div className="fixed top-0 left-0 right-0 z-50 flex items-center justify-between gap-4 bg-destructive px-6 py-3 text-destructive-foreground shadow-lg">
      <div className="flex items-center gap-3">
        <span className="text-xl">⚠️</span>
        <p className="text-sm font-medium">{t("tokenRevokedMessage")}</p>
      </div>
      <button
        onClick={onReauthenticate}
        className="rounded-lg bg-card px-4 py-2 text-sm font-semibold text-destructive hover:bg-destructive-muted transition-colors"
      >
        {t("reauthenticate")}
      </button>
    </div>
  );
}

export default function DashboardLayoutClient({ children }: { children: ReactNode }) {
  const router = useRouter();
  const t = useTranslations("dashboard.layoutBanners");
  const locale = useLocale();
  // The dashboard page redirects signed-out visitors on the server. Client-side
  // "unauthenticated" can also mean a session request failed under load, so it
  // is not treated as a sign-out here; confirmed expiry is handled on 401 below.
  const { data: session, status } = useSession();

  const [showTokenBanner, setShowTokenBanner] = useState(false);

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
        const sessionStillActive = await hasActiveSession(originalFetch);

        if (!sessionStillActive) {
          toast.error(t("sessionExpired"));
          await signOut({ redirect: false });
          router.push("/auth/signin");
        }

        return cloned;
      }

      return response;
    };

    return () => {
      window.fetch = originalFetch;
    };
  }, [locale, router, t]);

  const handleReauthenticate = async () => {
    setShowTokenBanner(false);
    await signOut({ redirect: false });
    router.push("/auth/signin");
  };

  if (status === "loading") return null;

  return (
    <>
      {showTokenBanner && (
        <TokenRevokedBanner onReauthenticate={handleReauthenticate} />
      )}
      <AppShell>{children}</AppShell>
    </>
  );
}
