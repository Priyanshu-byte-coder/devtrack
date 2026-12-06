"use client";

import { useTranslations } from "next-intl";
import { InfoTip } from "@/components/ui/info-tip";

/**
 * Says how language percentages are worked out: commits split across each
 * repository's languages by byte share (see src/lib/language-shares.ts).
 */
export default function LanguageShareInfo({
  tone = "card",
  side = "bottom",
  year,
  className,
}: {
  tone?: "card" | "cabinet";
  side?: "top" | "bottom";
  /** Year in Code passes its year; the dashboard covers the last 90 days. */
  year?: number;
  className?: string;
}) {
  const t = useTranslations("languageShares");
  const cabinet = tone === "cabinet";

  return (
    <InfoTip
      label={t("infoLabel")}
      tone={tone}
      side={side}
      className={className}
    >
      <span
        className={`block font-pixel text-[10px] font-normal uppercase tracking-[0.16em] ${
          cabinet ? "text-[var(--level-c)]" : "text-[var(--accent)]"
        }`}
      >
        {t("title")}
      </span>
      <span
        className={`mt-2 block text-[13px] font-normal normal-case leading-5 tracking-normal ${
          cabinet ? "text-slate-200" : "text-[var(--card-foreground)]"
        }`}
      >
        {t("body")}
      </span>
      <span
        className={`mt-3 block whitespace-pre-line px-2.5 py-2 font-mono text-[11px] leading-[1.6] font-normal normal-case tracking-normal tabular-nums ${
          cabinet
            ? "bg-white/[0.06] text-slate-100"
            : "bg-[var(--control)] text-[var(--card-foreground)]"
        }`}
      >
        {t("example")}
      </span>
      <span
        className={`mt-3 block text-xs font-normal normal-case tracking-normal ${
          cabinet ? "text-slate-400" : "text-[var(--muted-foreground)]"
        }`}
      >
        {year === undefined
          ? t("scopeRecent")
          : t("scopeYear", { year: String(year) })}
      </span>
    </InfoTip>
  );
}
