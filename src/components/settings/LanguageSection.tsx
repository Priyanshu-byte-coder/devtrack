"use client";

import { nativeSelectClass } from "@/components/ui/select";
import { useTranslations } from "next-intl";
import { localeMetadata, locales, type AppLocale } from "@/i18n/config";

interface LanguageSectionProps {
  preferredLocale: AppLocale;
  savingLanguage: boolean;
  onSaveLanguage: (value: AppLocale) => void;
}

/** Language: the preferred locale selector. */
export default function LanguageSection({
  preferredLocale,
  savingLanguage,
  onSaveLanguage,
}: LanguageSectionProps) {
  const t = useTranslations("settings");
  const common = useTranslations("common");
  const handleSaveLanguage = onSaveLanguage;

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
            className={`${nativeSelectClass} mt-2 w-full px-4 py-2 text-sm disabled:opacity-60`}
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
