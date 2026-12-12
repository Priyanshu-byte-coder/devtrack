"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { localeMetadata, locales, type AppLocale } from "@/i18n/config";
import { toast } from "sonner";
import type { UserSettings } from "@/hooks/useUserSettings";

interface LanguageSectionProps {
  settings: UserSettings;
  onUpdateSettings: (updated: UserSettings) => void;
}

export default function LanguageSection({
  settings,
  onUpdateSettings,
}: LanguageSectionProps) {
  const t = useTranslations("settings");
  const common = useTranslations("common");
  const activeLocale = useLocale() as AppLocale;
  const router = useRouter();

  const [preferredLocale, setPreferredLocale] = useState<AppLocale>(
    (settings.preferred_locale as AppLocale) || activeLocale
  );
  const [savingLanguage, setSavingLanguage] = useState(false);

  const handleSaveLanguage = async (value: AppLocale) => {
    setPreferredLocale(value);
    setSavingLanguage(true);

    try {
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ preferred_locale: value }),
      });

      if (res.ok) {
        const updated = await res.json();
        onUpdateSettings(updated);
        setPreferredLocale(updated.preferred_locale || value);
        toast.success(t("languageSaved"));
        router.refresh();
      } else {
        const err = await res.json();
        toast.error(err.error || t("languageSaveFailed"));
      }
    } catch {
      toast.error(t("languageSaveFailed"));
    } finally {
      setSavingLanguage(false);
    }
  };

  return (
    <div
      id="settings-language"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div>
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("languageTitle")}
          </h2>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            {t("languageDescription")}
          </p>
        </div>
        <div className="w-full md:w-64">
          <label
            htmlFor="preferred-locale"
            className="block text-sm font-medium text-[var(--card-foreground)]"
          >
            {t("languageSelectLabel")}
          </label>
          <select
            id="preferred-locale"
            name="preferredLocale"
            value={preferredLocale}
            disabled={savingLanguage}
            onChange={(event) =>
              handleSaveLanguage(event.target.value as AppLocale)
            }
            className="mt-2 w-full rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)] focus-visible:ring-2 focus-visible:ring-[var(--accent)] disabled:opacity-60"
          >
            {locales.map((locale) => (
              <option key={locale} value={locale}>
                {localeMetadata[locale].nativeLabel}
              </option>
            ))}
          </select>
          {savingLanguage && (
            <p className="mt-2 text-xs text-[var(--muted-foreground)]">
              {common("saving")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
