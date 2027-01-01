"use client";

import { useTranslations } from "next-intl";
import PageHeader from "@/components/shell/PageHeader";

/** Shown while the page, the session or the settings are loading. */
export function SettingsLoadingState() {
  const t = useTranslations("settings");

  return (
    <div role="status" aria-label={t("loadingLabel")}>
      <PageHeader title={t("title")} as="p" />
      <div className="set-list grid gap-12">
        {[1, 2, 3].map((i) => (
          <div key={i} className="dash-wait h-40" />
        ))}
      </div>
    </div>
  );
}

/** Shown when the settings request finished without returning settings. */
export function SettingsLoadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("settings");

  return (
    <section aria-labelledby="settings-load-error" className="py-12">
      <h1 id="settings-load-error" className="nd-h1">
        {t("loadError.title")}
      </h1>
      <p className="my-8 text-xl">{t("loadError.description")}</p>
      <button type="button" className="nd-btn" onClick={onRetry}>
        {t("loadError.retry")}
      </button>
    </section>
  );
}
