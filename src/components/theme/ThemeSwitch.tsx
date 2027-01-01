"use client";

import { useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";
import PixelIcon from "@/components/shell/PixelIcon";
import { cn } from "@/lib/utils";
import { getTheme, subscribeTheme, switchTheme } from "./theme";

/** Day or night for the whole site. `label` also writes out what it does. */
export default function ThemeSwitch({
  label = false,
  className,
}: {
  label?: boolean;
  className?: string;
}) {
  const t = useTranslations("navigation.theme");
  const theme = useSyncExternalStore(subscribeTheme, getTheme, () => "dark");
  const name = t(theme === "dark" ? "toLight" : "toDark");

  return (
    <button
      type="button"
      className={cn("nd-line theme-switch", className)}
      aria-label={label ? undefined : name}
      title={label ? undefined : name}
      onClick={(event) => {
        const box = event.currentTarget.getBoundingClientRect();
        switchTheme(box.x + box.width / 2, box.y + box.height / 2);
      }}
    >
      {/* Both are here and CSS picks, so the right one is there from the start. */}
      <span className="theme-switch__sun">
        <PixelIcon name="sun" />
      </span>
      <span className="theme-switch__moon">
        <PixelIcon name="moon" />
      </span>
      {label && name}
    </button>
  );
}
