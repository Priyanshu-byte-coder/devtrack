"use client";

import { useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import { Field } from "@/components/settings/SettingsParts";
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

  return (
    <Widget id="settings-language" title={t("languageTitle")}>
      <Field
        label={t("languageSelectLabel")}
        htmlFor="preferred-locale"
        hint={savingLanguage && common("saving")}
      >
        <select
          id="preferred-locale"
          name="preferredLocale"
          value={preferredLocale}
          disabled={savingLanguage}
          onChange={(event) => onSaveLanguage(event.target.value as AppLocale)}
        >
          {locales.map((locale) => (
            <option key={locale} value={locale}>
              {localeMetadata[locale].nativeLabel}
            </option>
          ))}
        </select>
      </Field>
    </Widget>
  );
}
