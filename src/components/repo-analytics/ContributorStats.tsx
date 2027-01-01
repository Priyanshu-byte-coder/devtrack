"use client";

import Image from "next/image";
import { useTranslations } from "next-intl";
import { RepoContributorData } from "@/lib/repo-analytics-types";

export default function ContributorStats({
  contributors,
}: {
  contributors: RepoContributorData[];
}) {
  const t = useTranslations("repositories");
  if (contributors.length === 0) {
    return <p>{t("analyticsSheet.noContributorData")}</p>;
  }
  const top = Math.max(1, ...contributors.map((c) => c.contributions));
  return (
    <ul className="grid gap-4">
      {contributors.map((contributor) => (
        <li key={contributor.login} className="flex items-center gap-4">
          <Image
            src={contributor.avatarUrl}
            alt=""
            width={44}
            height={44}
            className="h-11 w-11 shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap justify-between gap-x-4">
              <a
                href={`https://github.com/${encodeURIComponent(contributor.login)}`}
                target="_blank"
                rel="noopener noreferrer"
                className="min-w-0 break-words font-semibold text-[var(--foreground)] underline-offset-4 hover:underline"
              >
                {contributor.login}
              </a>
              <span>
                {t("analyticsSheet.commitsCount", {
                  count: contributor.contributions,
                })}
              </span>
            </div>
            <div className="dash-meter mt-1 !h-4" aria-hidden="true">
              <span
                style={{ width: `${(contributor.contributions / top) * 100}%` }}
              />
            </div>
          </div>
        </li>
      ))}
    </ul>
  );
}
