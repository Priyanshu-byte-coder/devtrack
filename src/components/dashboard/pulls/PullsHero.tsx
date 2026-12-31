"use client";

import { useLocale, useTranslations } from "next-intl";
import PageHero from "@/components/nd/PageHero";
import { pullScene } from "./pullScene";
import TrainStage from "./TrainStage";
import "@/components/dashboard/parts.css";
import "./pulls.css";

/** The merge line, with the three numbers people come for. */
export default function PullsHero() {
  const t = useTranslations("pullRequests");
  const pulls = pullScene.use();
  const format = new Intl.NumberFormat(useLocale());

  return (
    <PageHero
      title={<span className="dash-ink">{t("pageTitle")}</span>}
      stage={<TrainStage />}
      className="dash-scene pulls-hero"
    >
      {pulls && (
        <ul className="nd-stats">
          <li>
            <b>{format.format(pulls.merged)}</b>
            {t("stats.merged")}
          </li>
          <li>
            <b className="dash-ink [--ink:var(--c-cyan)]">
              {format.format(pulls.openNow)}
            </b>
            {t("filters.open")}
          </li>
          {pulls.mergeRate !== null && (
            <li>
              <b className="dash-ink [--ink:var(--c-gold)]">
                {Math.round(pulls.mergeRate * 100)}%
              </b>
              {t("stats.mergeRate")}
            </li>
          )}
        </ul>
      )}
    </PageHero>
  );
}
