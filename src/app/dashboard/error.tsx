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
    <div role="alert" className="py-12">
      <h1 className="nd-h1 text-[var(--c-red)]">{t("title")}</h1>
      <p className="my-8 max-w-xl text-xl">{t("description")}</p>
      <button
        type="button"
        onClick={reset}
        className="nd-btn"
        aria-label={t("tryAgainLabel")}
      >
        {t("tryAgain")}
      </button>
    </div>
  );
}
