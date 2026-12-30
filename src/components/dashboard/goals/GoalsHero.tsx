"use client";

import { useTranslations } from "next-intl";
import PageHero from "@/components/nd/PageHero";
import { goalScene } from "./goalScene";
import RocketStage from "./RocketStage";
import "@/components/dashboard/parts.css";
import "./goals.css";

/** The launch site, how many goals are on it, and the way to a new one. */
export default function GoalsHero() {
  const t = useTranslations("goals");
  const goals = goalScene.use();
  const done = goals?.filter((goal) => goal.current >= goal.target).length;

  return (
    <PageHero
      title={<span className="text-[var(--nav-c)]">{t("title")}</span>}
      stage={<RocketStage />}
      className="dash-scene goals-hero"
    >
      <div className="flex flex-wrap items-center gap-x-12 gap-y-6 lg:block lg:space-y-7">
        {goals && goals.length > 0 && (
          <ul className="nd-stats">
            <li>
              <b>{goals.length - done!}</b>
              {t("filters.statuses.active")}
            </li>
            <li>
              <b className="!text-[var(--c-green)]">{done}</b>
              {t("filters.statuses.completed")}
            </li>
          </ul>
        )}
        <a href="#create-goal-form" className="nd-btn">
          {t("form.submit")}
        </a>
      </div>
    </PageHero>
  );
}
