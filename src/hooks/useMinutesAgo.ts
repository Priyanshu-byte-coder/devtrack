"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";

function getElapsedMinutes(lastUpdated: Date): number {
  return Math.max(
    0,
    Math.floor((Date.now() - lastUpdated.getTime()) / 60_000)
  );
}

export function useMinutesAgo(lastUpdated: Date | null): string | null {
  const t = useTranslations("common");
  const locale = useLocale();
  const [minutesAgo, setMinutesAgo] = useState(() =>
    lastUpdated ? getElapsedMinutes(lastUpdated) : 0
  );

  useEffect(() => {
    if (!lastUpdated) {
      setMinutesAgo(0);
      return;
    }

    setMinutesAgo(getElapsedMinutes(lastUpdated));
    const interval = setInterval(() => {
      setMinutesAgo(getElapsedMinutes(lastUpdated));
    }, 60_000);

    return () => clearInterval(interval);
  }, [lastUpdated]);

  if (!lastUpdated) return null;

  if (minutesAgo === 0) {
    return t("updatedJustNow");
  }

  return t("updatedMinAgo", {
    minutes: new Intl.NumberFormat(locale).format(minutesAgo),
  });
}
