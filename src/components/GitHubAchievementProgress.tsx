"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { AchievementProgressInfo } from "@/lib/achievement-progress";

type FetchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "success"; items: AchievementProgressInfo[] };

function ProgressBar({ percent, title }: { percent: number; title: string }) {
  const format = useFormatter();
  const clamped = Math.min(100, Math.max(0, percent));
  return (
    <div
      role="progressbar"
      aria-label={title}
      aria-valuetext={format.number(clamped / 100, { style: "percent" })}
      aria-valuenow={clamped}
      aria-valuemin={0}
      aria-valuemax={100}
      className="h-2 w-full overflow-hidden rounded-full bg-[var(--border)]"
    >
      <div
        className="h-full rounded-full bg-[var(--accent)] transition-[width] duration-500"
        style={{ width: `${clamped}%` }}
      />
    </div>
  );
}

function AchievementCard({ item }: { item: AchievementProgressInfo }) {
  const t = useTranslations("achievementProgress");
  const format = useFormatter();
  const metric =
    item.slug === "pull-shark"
      ? "pullShark"
      : item.slug === "galaxy-brain"
        ? "galaxyBrain"
        : null;
  const description =
    metric && item.currentValue !== undefined
      ? item.nextMilestone
        ? t(`metrics.${metric}.towardsTier`, {
            current: format.number(item.currentValue),
            threshold: format.number(item.nextMilestone.threshold),
          })
        : t(`metrics.${metric}.allTiers`, { current: item.currentValue })
      : item.progressDescription;

  return (
    <div className="border border-[var(--border)] bg-[var(--control)] p-4">
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-sm font-medium text-[var(--card-foreground)]">
          {item.title}
        </span>
        {item.dataAvailable && item.nextMilestone && (
          <span className="rounded-full bg-[var(--border)] px-2 py-0.5 text-xs text-[var(--muted-foreground)]">
            {t(`tiers.${item.nextMilestone.tier}`)}
          </span>
        )}
      </div>

      {item.dataAvailable ? (
        <>
          <ProgressBar percent={item.progressPercent ?? 0} title={item.title} />
          <p className="mt-1.5 text-xs text-[var(--muted-foreground)]">
            {description ?? ""}
          </p>
        </>
      ) : (
        <p className="text-xs text-[var(--muted-foreground)] italic">
          {t("unavailable")}
        </p>
      )}
    </div>
  );
}

function SkeletonCard() {
  return (
    <div
      aria-hidden="true"
      className="h-20 animate-pulse rounded-lg bg-[var(--card-muted)]"
    />
  );
}

export default function GitHubAchievementProgress() {
  const t = useTranslations("achievementProgress");
  const [state, setState] = useState<FetchState>({ status: "idle" });

  useEffect(() => {
    setState({ status: "loading" });

    fetch("/api/metrics/achievement-progress")
      .then(async (res) => {
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.json() as Promise<AchievementProgressInfo[]>;
      })
      .then((items) =>
        setState({
          status: "success",
          items: Array.isArray(items) ? items : [],
        })
      )
      .catch(() => setState({ status: "error" }));
  }, []);

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <h2 className="mb-1 font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
        {t("title")}
      </h2>
      <p className="mb-4 text-xs text-[var(--muted-foreground)]">
        {t("description")}
      </p>

      {state.status === "loading" || state.status === "idle" ? (
        <div
          role="status"
          aria-live="polite"
          aria-busy="true"
          className="space-y-3"
        >
          <span className="sr-only">{t("loading")}</span>
          {[1, 2, 3, 4].map((i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      ) : state.status === "error" ? (
        <p className="text-sm text-[var(--muted-foreground)]">
          {t("loadError")}
        </p>
      ) : state.items.length === 0 ? (
        <p className="text-sm text-[var(--muted-foreground)]">
          {t("allUnlocked")}
        </p>
      ) : (
        <div className="space-y-3">
          {state.items.map((item) => (
            <AchievementCard key={item.slug} item={item} />
          ))}
        </div>
      )}
    </div>
  );
}
