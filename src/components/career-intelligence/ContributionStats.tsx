"use client";

import React, { useEffect, useState } from "react";
import {
  GitPullRequest,
  FolderGit2,
  Code2,
  Plus,
  Minus,
  Eye,
} from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { cn } from "@/lib/utils";
import type { ContributionScores, DomainScore } from "@/types/cv-types";

interface ContributionStatsProps {
  scores: ContributionScores;
  domains: DomainScore[];
}

function Counter({
  value,
  locale,
  className,
}: {
  value: number;
  locale: string;
  className?: string;
}) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let start = 0;
    const end = value;
    if (end === 0) {
      setCount(0);
      return;
    }
    const duration = 1000; // 1 second
    const increment = Math.ceil(end / 30);
    const stepTime = Math.abs(Math.floor(duration / 30));

    const timer = setInterval(() => {
      start += increment;
      if (start >= end) {
        clearInterval(timer);
        setCount(end);
      } else {
        setCount(start);
      }
    }, stepTime);

    return () => clearInterval(timer);
  }, [value]);

  return (
    <span className={className}>
      {new Intl.NumberFormat(locale).format(count)}
    </span>
  );
}

export default function ContributionStats({
  scores,
  domains: _domains,
}: ContributionStatsProps) {
  const t = useTranslations("careerIntelligence");
  const locale = useLocale();

  // Count total technologies
  const totalTech = scores.topLanguages.length;

  const stats = [
    {
      label: t("stats.prsMerged"),
      value: scores.totalPRsMerged,
      icon: GitPullRequest,
      colorClass: "text-[var(--chart-7)]",
      frameClass: "hover:[--px-c:var(--chart-7)]",
    },
    {
      label: t("stats.repositories"),
      value: scores.totalReposContributed,
      icon: FolderGit2,
      colorClass: "text-[var(--chart-4)]",
      frameClass: "hover:[--px-c:var(--chart-4)]",
    },
    {
      label: t("stats.languages"),
      value: totalTech,
      icon: Code2,
      colorClass: "text-[var(--chart-3)]",
      frameClass: "hover:[--px-c:var(--chart-3)]",
    },
    {
      label: t("stats.linesAdded"),
      value: scores.totalAdditions,
      icon: Plus,
      colorClass: "text-[var(--chart-2)]",
      frameClass: "hover:[--px-c:var(--chart-2)]",
    },
    {
      label: t("stats.linesRemoved"),
      value: scores.totalDeletions,
      icon: Minus,
      colorClass: "text-[var(--chart-5)]",
      frameClass: "hover:[--px-c:var(--chart-5)]",
    },
    {
      label: t("stats.reviews"),
      value: scores.totalReviews,
      icon: Eye,
      colorClass: "text-[var(--chart-8)]",
      frameClass: "hover:[--px-c:var(--chart-8)]",
    },
  ];

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6">
      {stats.map((stat) => {
        const Icon = stat.icon;
        return (
          <div
            key={stat.label}
            className={cn(
              "px-frame bg-[var(--card)] px-4 py-3",
              stat.frameClass
            )}
          >
            <p className="flex items-center gap-1.5 text-xs font-medium text-[var(--muted-foreground)]">
              <Icon
                className={cn("h-3.5 w-3.5", stat.colorClass)}
                aria-hidden="true"
              />
              {stat.label}
            </p>
            <div className="mt-1 text-xl font-semibold tabular-nums text-[var(--foreground)]">
              <Counter value={stat.value} locale={locale} />
            </div>
          </div>
        );
      })}
    </div>
  );
}
