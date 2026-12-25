"use client";

import { useTranslations } from "next-intl";

/** Suspense fallback shown while the settings page shell loads. */
export function SettingsPageFallback() {
  return (
    <div className="min-h-screen bg-[var(--background)] p-4 md:p-8 text-[var(--foreground)] transition-colors">
      <div className="max-w-2xl mx-auto">
        <div className="px-frame bg-[var(--card)] p-6">
          <h1 className="mb-4 text-3xl font-bold text-[var(--foreground)]">
            Settings
          </h1>
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 bg-[var(--card-muted)] rounded animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Skeleton shown while the session or the settings request is loading. */
export function SettingsLoadingState() {
  return (
    <div className="min-h-screen bg-[var(--background)] p-4 md:p-8 text-[var(--foreground)] transition-colors">
      <div className="max-w-2xl mx-auto">
        <div className="px-frame bg-[var(--card)] p-6">
          <div className="h-8 w-48 bg-[var(--card-muted)] rounded animate-pulse mb-4" />
          <div className="space-y-4">
            {[1, 2, 3].map((i) => (
              <div
                key={i}
                className="h-20 bg-[var(--card-muted)] rounded animate-pulse"
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/** Shown when the settings request finished without returning settings. */
export function SettingsLoadError({ onRetry }: { onRetry: () => void }) {
  const t = useTranslations("settings");

  return (
    <div className="min-h-screen bg-[var(--background)] p-4 md:p-8 text-[var(--foreground)] transition-colors">
      <div className="max-w-2xl mx-auto">
        <section
          aria-labelledby="settings-load-error"
          className="px-frame bg-[var(--card)] px-4 py-12 text-center"
        >
          <h1
            id="settings-load-error"
            className="font-pixel text-sm uppercase text-[var(--card-foreground)]"
          >
            {t("loadError.title")}
          </h1>
          <p className="mt-2 text-sm text-[var(--muted-foreground)]">
            {t("loadError.description")}
          </p>
          <button type="button" className="px-btn mt-6" onClick={onRetry}>
            {t("loadError.retry")}
          </button>
        </section>
      </div>
    </div>
  );
}
