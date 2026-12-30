"use client";

import { useTranslations } from "next-intl";
import KartError from "@/components/kart/KartError";

export default function RepoComparisonError({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  const t = useTranslations("repoComparison.error");
  return (
    <KartError
      scene="bump"
      title={t("heading")}
      retry={t("tryAgain")}
      onRetry={reset}
    >
      <p className="nd-note">{error.message}</p>
    </KartError>
  );
}
