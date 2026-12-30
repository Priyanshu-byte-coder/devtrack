"use client";

import { useTranslations } from "next-intl";

export default function Error({
  error,
  reset,
}: {
  error: Error;
  reset: () => void;
}) {
  const t = useTranslations("repoComparison.error");
  return (
    <div role="alert" className="py-12">
      <h1 className="nd-h1 text-[var(--c-red)]">{t("heading")}</h1>
      <p className="my-8 max-w-xl break-words text-xl">{error.message}</p>
      <button type="button" onClick={() => reset()} className="nd-btn">
        {t("tryAgain")}
      </button>
    </div>
  );
}
