"use client";

import { useTranslations } from "next-intl";
import { InfoTip } from "@/components/ui/info-tip";

/**
 * Says how Year in Code works out language percentages: commits split across
 * each repository's languages by byte share (see src/lib/language-shares.ts).
 */
export default function LanguageShareInfo({ year }: { year: number }) {
  const t = useTranslations("languageShares");

  return (
    <InfoTip label={t("infoLabel")}>
      <span className="info-tip__title">{t("title")}</span>
      <span>{t("body")}</span>
      <span className="info-tip__example">{t("example")}</span>
      <span>{t("scopeYear", { year: String(year) })}</span>
    </InfoTip>
  );
}
