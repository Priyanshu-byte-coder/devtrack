"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import "@/components/dashboard/parts.css";
import "@/components/dashboard/goals/goals.css";
import type { AchievementProgressInfo } from "@/lib/achievement-progress";

type FetchState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "success"; items: AchievementProgressInfo[] };

const TIER_TONES: Record<string, string> = {
  Bronze: "#d9955c",
  Silver: "#a9b9d6",
  Gold: "var(--c-gold)",
};

function AchievementRow({ item }: { item: AchievementProgressInfo }) {
  const t = useTranslations("achievementProgress");
  const format = useFormatter();
  const percent = Math.min(100, Math.max(0, item.progressPercent ?? 0));
  const tier = item.nextMilestone?.tier;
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
    <li
      className="goal-row !py-6"
      style={{ ["--tone" as string]: TIER_TONES[tier ?? "Gold"] }}
    >
      <div>
        <p className="dash-name">{item.title}</p>
        <p className="mt-1">
          {item.dataAvailable ? (description ?? "") : t("unavailable")}
        </p>
      </div>
      {item.dataAvailable && tier && (
        <p className="dash-count !text-[34px]">{t(`tiers.${tier}`)}</p>
      )}
      {item.dataAvailable && (
        <div
          role="progressbar"
          aria-label={item.title}
          aria-valuetext={format.number(percent / 100, { style: "percent" })}
          aria-valuenow={percent}
          aria-valuemin={0}
          aria-valuemax={100}
          className="dash-meter"
        >
          <span style={{ width: `${percent}%` }} />
        </div>
      )}
    </li>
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
    <Widget title={t("title")} tone="var(--c-gold)">
      {state.status === "loading" || state.status === "idle" ? (
        <div role="status" aria-live="polite" aria-busy="true">
          <span className="sr-only">{t("loading")}</span>
          <div aria-hidden="true" className="dash-wait h-40" />
        </div>
      ) : state.status === "error" ? (
        <WidgetMessage error>{t("loadError")}</WidgetMessage>
      ) : state.items.length === 0 ? (
        <WidgetMessage>{t("allUnlocked")}</WidgetMessage>
      ) : (
        <>
          <p className="text-[17px]">{t("description")}</p>
          <ul className="dash-items">
            {state.items.map((item) => (
              <AchievementRow key={item.slug} item={item} />
            ))}
          </ul>
        </>
      )}
    </Widget>
  );
}
