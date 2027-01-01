"use client";

import { useLocale, useTranslations } from "next-intl";
import { GitCompare, HeartPulse } from "lucide-react";
import Link from "@/components/Link";
import StatsWait from "@/components/dashboard/StatsWait";
import PageHero from "@/components/nd/PageHero";
import PortStage from "./PortStage";
import { repoScene } from "./repoScene";
import "@/components/dashboard/parts.css";
import "./repos.css";

/** The port, the three totals, and the two tools for a closer look. */
export default function ReposHero() {
  const t = useTranslations("repositories");
  const repos = repoScene.use();
  const waiting = repoScene.useWaiting();
  const format = new Intl.NumberFormat(useLocale());

  return (
    <PageHero
      title={<span className="dash-ink">{t("pageTitle")}</span>}
      stage={<PortStage />}
      className="dash-scene repos-hero"
    >
      {waiting && (
        <StatsWait
          stats={[
            { label: t("carousel.statRepositories") },
            { label: t("carousel.statActiveThisWeek"), ink: "var(--c-green)" },
            { label: t("carousel.statCommits30d"), ink: "var(--c-gold)" },
          ]}
        />
      )}
      {repos && (
        <ul className="nd-stats">
          <li>
            <b>{format.format(repos.length)}</b>
            {t("carousel.statRepositories")}
          </li>
          <li>
            <b className="dash-ink [--ink:var(--c-green)]">
              {format.format(repos.filter((r) => r.week.some(Boolean)).length)}
            </b>
            {t("carousel.statActiveThisWeek")}
          </li>
          <li>
            <b className="dash-ink [--ink:var(--c-gold)]">
              {format.format(repos.reduce((sum, r) => sum + r.commits, 0))}
            </b>
            {t("carousel.statCommits30d")}
          </li>
        </ul>
      )}
      <div className="nd-row">
        <Link
          href="/dashboard/repo-health"
          className="nd-btn nd-btn-alt"
          style={{ ["--line" as string]: "var(--c-red)" }}
        >
          <HeartPulse aria-hidden="true" className="h-5 w-5" />
          {t("actions.repoHealth")}
        </Link>
        <Link
          href="/dashboard/repo-comparison"
          className="nd-btn nd-btn-alt"
          style={{ ["--line" as string]: "var(--c-orange)" }}
        >
          <GitCompare aria-hidden="true" className="h-5 w-5" />
          {t("actions.compareRepos")}
        </Link>
      </div>
    </PageHero>
  );
}
