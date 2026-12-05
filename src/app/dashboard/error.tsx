"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";

interface ErrorBoundaryProps {
  error: Error & { digest?: string };
  reset: () => void;
}

export default function DashboardError({ error, reset }: ErrorBoundaryProps) {
  const t = useTranslations("dashboard.errorScreen");

  useEffect(() => {
    console.error("[Dashboard Error Boundary]", error);
  }, [error]);

  return (
    <div
      className="flex min-h-[60vh] flex-col items-center justify-center gap-6 px-4"
      role="alert"
      aria-live="assertive"
    >
      <div className="px-frame bg-[var(--card)] p-8 text-center max-w-md w-full">
        <div className="mb-4 text-4xl" aria-hidden="true">
          ⚠️
        </div>
        <h2 className="text-xl font-semibold text-[var(--card-foreground)] mb-2">
          {t("title")}
        </h2>
        <p className="text-sm text-[var(--muted-foreground)] mb-6">
          {t("description")}
        </p>
        <button
          onClick={reset}
          className="inline-flex items-center justify-center rounded-lg bg-[var(--accent)] px-5 py-2.5 text-sm font-medium text-[var(--accent-foreground)] transition-colors hover:opacity-90 focus:outline-none focus:ring-2 focus:ring-[var(--ring)] focus:ring-offset-2"
          aria-label={t("tryAgainLabel")}
        >
          {t("tryAgain")}
        </button>
      </div>
    </div>
  );
}
