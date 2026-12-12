"use client";

import {
  registerDashboardRefresh,
  fetchDashboardMetric,
} from "@/lib/dashboard-sync";
import { useEffect, useState } from "react";
import {
  CalendarCheck,
  Flame,
  GitCommitHorizontal,
  GitMerge,
} from "lucide-react";
import { useAccount } from "@/components/AccountContext";
import { AnimatedNumber } from "@/components/motion/AnimatedNumber";
import { useLocale, useTranslations } from "next-intl";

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
  if (now === before)
    return (
      <span className="text-[var(--muted-foreground)]">
        {t("lastWeekEqual")}
      </span>
    );
  const up = now > before;
  const formattedDiff = new Intl.NumberFormat(locale).format(
    Math.abs(now - before)
  );

  return (
    <span className={up ? "text-success" : "text-[var(--muted-foreground)]"}>
      <span aria-hidden="true">{up ? "▲" : "▼"}</span>
      <span className="sr-only">{up ? t("up") : t("down")}</span>{" "}
      {t("vsLastWeek", { count: formattedDiff })}
    </span>
  );
}

/** Seven pixel segments, one per day of the week. */
function WeekMeter({ days }: { days: number }) {
  return (
    <span className="mt-2 flex gap-1" aria-hidden="true">
      {Array.from({ length: 7 }, (_, i) => (
        <span
          key={i}
          className={`h-2 flex-1 ${i < days ? "bg-success" : "bg-[var(--control)]"}`}
        />
      ))}
    </span>
  );
}

/** This week at a glance: four numbers, one request. */
export default function StatStrip() {
  const { selectedAccount } = useAccount();
  const [data, setData] = useState<WeeklySummary | null>(null);
  const [failed, setFailed] = useState(false);
  const t = useTranslations("dashboard");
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
        const res = await fetchDashboardMetric(
          `/api/metrics/weekly-summary?${params}`,
          sync
        );
        if (!res.ok) throw new Error("Failed to fetch weekly summary");
        const json: unknown = await res.json();
        if (!isWeeklySummary(json)) throw new Error("Invalid weekly summary");
        if (!cancelled && request === latest) setData(json);
      } catch (error) {
        if (!cancelled && request === latest) setFailed(true);
        if (sync) throw error;
      }
    }
    void refresh();
    const unregister = registerDashboardRefresh(() => refresh(true));
    return () => {
      unregister();
      cancelled = true;
    };
  }, [selectedAccount]);

  // Partial totals can't be compared with last week, so the weekly tiles say so
  // instead of showing a delta. The streak is computed separately.
  const partial = data?.complete === false && (
    <span className="text-[var(--muted-foreground)]">{t("partialWeek")}</span>
  );

  const tiles = [
    {
      label: t("streak"),
      icon: Flame,
      color: "#fb923c",
      value: data?.streak,
      unit: "D",
      glow: Boolean(data && data.streak > 0),
      note: data
        ? data.streak > 0
          ? t("keepItGoing")
          : t("commitTodayToStart")
        : null,
    },
    {
      label: t("commits"),
      icon: GitCommitHorizontal,
      color: "#6ba8ff",
      value: data?.commits.current,
      note: data
        ? partial || (
            <Delta
              now={data.commits.current}
              before={data.commits.previous}
              t={t}
              locale={locale}
            />
          )
        : null,
    },
    {
      label: t("prsMerged"),
      icon: GitMerge,
      color: "#c77dff",
      value: data?.prs.thisWeek.merged,
      note: data
        ? partial || (
            <Delta
              now={data.prs.thisWeek.merged}
              before={data.prs.lastWeek.merged}
              t={t}
              locale={locale}
            />
          )
        : null,
    },
    {
      label: t("activeDays"),
      icon: CalendarCheck,
      color: "#34d399",
      value: data?.activeDays.thisWeek,
      unit: "/7",
      meter: data?.activeDays.thisWeek,
      note: data
        ? partial || (
            <Delta
              now={data.activeDays.thisWeek}
              before={data.activeDays.lastWeek}
              t={t}
              locale={locale}
            />
          )
        : null,
    },
  ];

  return (
    <section
      aria-label={t("thisWeek")}
      className="grid grid-cols-2 gap-3 lg:grid-cols-4"
    >
      {tiles.map((tile) => {
        const Icon = tile.icon;
        return (
          <div
            key={tile.label}
            className="px-frame relative overflow-hidden bg-[var(--card)] p-4"
          >
            {/* Colour key along the top edge. */}
            <span
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1"
              style={{ background: tile.color }}
            />
            <div className="flex items-start justify-between gap-2">
              {/* Wraps instead of truncating: "PRs merged" and "Active days"
                  don't fit one line in a two-column grid on a phone. */}
              <span className="min-w-0 pt-1 font-pixel text-[10px] uppercase leading-relaxed tracking-[0.14em] text-[var(--muted-foreground)]">
                {tile.label}
                <span className="sr-only"> {t("thisWeekAriaLabel")}</span>
              </span>
              <span
                className={`flex h-7 w-7 shrink-0 items-center justify-center ${
                  tile.glow ? "animate-pulse" : ""
                }`}
                style={{
                  background: `color-mix(in srgb, ${tile.color} 16%, transparent)`,
                  color: tile.color,
                }}
              >
                <Icon className="h-4 w-4" aria-hidden="true" />
              </span>
            </div>
            {failed && !data ? (
              <p
                className="mt-2 font-pixel text-3xl text-[var(--muted-foreground)]"
                title={t("unavailableRightNow")}
              >
                —
              </p>
            ) : tile.value === null || tile.value === undefined ? (
              <div className="mt-3 h-8 w-16 animate-pulse bg-[var(--card-muted)]" />
            ) : (
              <p className="mt-2 font-pixel text-3xl tabular-nums leading-none text-[var(--card-foreground)]">
                <AnimatedNumber value={tile.value} />
                {tile.unit && (
                  <span className="ml-0.5 text-base text-[var(--muted-foreground)]">
                    {tile.unit}
                  </span>
                )}
              </p>
            )}
            {tile.meter !== undefined && <WeekMeter days={tile.meter} />}
            <p className="mt-2 text-xs">{tile.note}</p>
          </div>
        );
      })}
    </section>
  );
}
