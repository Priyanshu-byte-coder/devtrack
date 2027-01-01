"use client";

import { registerDashboardRefresh } from "@/lib/dashboard-sync";
import { useEffect, useState } from "react";
import { useAccount } from "@/components/AccountContext";
import { AnimatedNumber } from "@/components/motion/AnimatedNumber";
import { useLocale, useTranslations } from "next-intl";
import { showOnScreen } from "@/components/dashboard/cabinet/screen";
import NumberWait from "@/components/shell/NumberWait";

type WeeklySummary = {
  commits: { current: number; previous: number };
  prs: { thisWeek: { merged: number }; lastWeek: { merged: number } };
  activeDays: { thisWeek: number; lastWeek: number };
  streak: number;
  /** False when the weekly totals were counted from only part of the data. */
  complete?: boolean;
};

function isWeeklySummary(value: unknown): value is WeeklySummary {
  const v = value as WeeklySummary | null;
  return (
    !!v &&
    typeof v.streak === "number" &&
    typeof v.commits?.current === "number" &&
    typeof v.prs?.thisWeek?.merged === "number" &&
    typeof v.prs?.lastWeek?.merged === "number" &&
    typeof v.activeDays?.thisWeek === "number"
  );
}

function Delta({
  now,
  before,
  t,
  locale,
}: {
  now: number;
  before: number;
  t: (key: string, values?: Record<string, string | number>) => string;
  locale: string;
}) {
  if (now === before) return <>{t("lastWeekEqual")}</>;
  const up = now > before;
  const formattedDiff = new Intl.NumberFormat(locale).format(
    Math.abs(now - before)
  );

  return (
    <span className={up ? "text-[var(--accent-ink)]" : undefined}>
      <span aria-hidden="true">{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? t("up") : t("down")}</span>{" "}
      {t("vsLastWeek", { count: formattedDiff })}
    </span>
  );
}

/** The streak, huge, and this week's three totals. One request for all four. */
export default function StatStrip() {
  const { selectedAccount } = useAccount();
  const [data, setData] = useState<WeeklySummary | null>(null);
  const [failed, setFailed] = useState(false);
  const t = useTranslations("dashboard");
  const common = useTranslations("common");
  const locale = useLocale();

  useEffect(() => {
    let cancelled = false;
    const params = new URLSearchParams({
      timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC",
    });
    if (selectedAccount) params.set("accountId", selectedAccount);
    let latest = 0;
    async function refresh(sync = false) {
      const request = ++latest;
      setFailed(false);
      try {
        const res = await fetch(`/api/metrics/weekly-summary?${params}`);
        if (!res.ok) throw new Error("Failed to fetch weekly summary");
        const json: unknown = await res.json();
        if (!isWeeklySummary(json)) throw new Error("Invalid weekly summary");
        if (cancelled || request !== latest) return;
        setData(json);
        showOnScreen({ streak: json.streak, loading: false });
      } catch (error) {
        if (!cancelled && request === latest) {
          setFailed(true);
          showOnScreen({ loading: false });
        }
        if (sync) throw error;
      }
    }
    // Another account's numbers must not stand in for this one's.
    setData(null);
    showOnScreen({ streak: null, loading: true });
    void refresh();
    const unregister = registerDashboardRefresh(() => refresh(true));
    return () => {
      unregister();
      cancelled = true;
    };
  }, [selectedAccount]);

  // Partial totals can't be compared with last week, so they say so instead of
  // showing a delta. The streak is computed separately.
  const partial = data?.complete === false && t("partialWeek");
  const delta = (now: number, before: number) =>
    partial || <Delta now={now} before={before} t={t} locale={locale} />;

  const totals = [
    {
      label: t("commits"),
      color: "var(--c-cyan)",
      value: data?.commits.current,
      note: data && delta(data.commits.current, data.commits.previous),
    },
    {
      label: t("prsMerged"),
      color: "var(--c-purple)",
      value: data?.prs.thisWeek.merged,
      note: data && delta(data.prs.thisWeek.merged, data.prs.lastWeek.merged),
    },
    {
      label: t("activeDays"),
      color: "var(--c-green)",
      value: data?.activeDays.thisWeek,
      unit: "/7",
      note: data && delta(data.activeDays.thisWeek, data.activeDays.lastWeek),
    },
  ];
  const number = (value: number | undefined) =>
    value !== undefined ? (
      <AnimatedNumber value={value} />
    ) : failed ? (
      <span aria-hidden="true">?</span>
    ) : (
      <NumberWait />
    );

  return (
    <section aria-label={t("thisWeek")}>
      <p className="hq-streak">
        <b>{number(data?.streak)}</b>
        <span>
          <strong>{t("streak")}</strong>
          {data ? (
            t(data.streak > 0 ? "keepItGoing" : "commitTodayToStart")
          ) : (
            <span role="status">
              {failed ? t("unavailableRightNow") : common("loading")}
            </span>
          )}
        </span>
      </p>
      <ul className="nd-stats hq-totals">
        {totals.map(({ label, color, value, unit, note }) => (
          <li key={label}>
            <b style={{ ["--tone" as string]: color }}>
              {number(value)}
              {(data || failed) && unit}
            </b>
            <strong>
              {label}
              <span className="sr-only"> {t("thisWeekAriaLabel")}</span>
            </strong>
            <br />
            {note}
          </li>
        ))}
      </ul>
    </section>
  );
}
