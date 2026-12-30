"use client";

import ThemePresetPicker from "@/components/ThemePresetPicker";
import { useTranslations } from "next-intl";

/** Appearance: the theme preset picker. */
export default function AppearanceSection() {
  const t = useTranslations("settings");

  return (
    <div
      id="settings-appearance"
      className="mt-6 scroll-mt-24 px-frame bg-[var(--card)] p-6"
    >
      <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
        {t("appearanceTitle")}
      </h2>

      <p className="mt-1 text-sm text-[var(--muted-foreground)] mb-6">
        {t("appearanceDescription")}
      </p>

      <ThemePresetPicker />
    </div>
  );
}
