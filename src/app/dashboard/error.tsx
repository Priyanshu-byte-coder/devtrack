"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import KartError from "@/components/kart/KartError";

interface ErrorBoundaryProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/** A pit stop: Bit is on it, and the data is fine. */
export default function DashboardError({ error, reset }: ErrorBoundaryProps) {
  const t = useTranslations("dashboard.errorScreen");

  useEffect(() => {
    console.error("[Dashboard Error Boundary]", error);
  }, [error]);

  return (
    <KartError
      scene="pit"
      title={t("title")}
      retry={t("tryAgain")}
      onRetry={reset}
    >
      <p className="nd-note">{t("description")}</p>
    </KartError>
  );
}
