"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import RunError from "@/components/run/RunError";

interface ErrorBoundaryProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** Bit is on it, and the data is fine. */
export default function DashboardError({ error, reset }: ErrorBoundaryProps) {
  const t = useTranslations("dashboard.errorScreen");

  useEffect(() => {
    console.error("[Dashboard Error Boundary]", error);
  }, [error]);

  return (
    <RunError
      scene="bump"
      title={t("title")}
      retry={t("tryAgain")}
      onRetry={reset}
    >
      <p className="nd-note">{t("description")}</p>
    </RunError>
  );
}
