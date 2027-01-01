"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import RunError from "@/components/run/RunError";

export default function RepoComparisonError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  const t = useTranslations("repoComparison.error");

  useEffect(() => {
    console.error("[Repo comparison error boundary]", error);
  }, [error]);

  return (
    <RunError
      scene="bump"
      title={t("heading")}
      retry={t("tryAgain")}
      onRetry={reset}
    >
      <p className="nd-note">{t("description")}</p>
    </RunError>
  );
}
