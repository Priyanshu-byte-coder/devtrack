"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import RepoCarousel from "./RepoCarousel";
import { ExplorerRepoCardData } from "@/lib/repo-analytics-types";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { repoScene } from "@/components/dashboard/repos/repoScene";
import { useAccount } from "@/components/AccountContext";
import { ShownError, shownMessage } from "@/lib/shown-error";

export default function RepoAnalyticsExplorer() {
  const t = useTranslations("repositories");
  const hq = useTranslations("hq.repos");
  const { selectedAccount } = useAccount();
  const [repos, setRepos] = useState<ExplorerRepoCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchRepos = useCallback(() => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (selectedAccount !== null) {
      params.set("accountId", selectedAccount);
    }
    const query = params.toString();
    fetch(`/api/metrics/repo-explorer${query ? `?${query}` : ""}`)
      .then((res) => {
        if (res.status === 429) throw new ShownError(hq("rateLimited"));
        if (!res.ok) throw new Error();
        return res.json();
      })
      .then((json: { repos?: ExplorerRepoCardData[] }) =>
        setRepos(json.repos ?? [])
      )
      .catch((err: unknown) => setError(shownMessage(err, hq("loadFailed"))))
      .finally(() => setLoading(false));
  }, [selectedAccount, hq]);

  useEffect(() => {
    fetchRepos();
  }, [fetchRepos]);

  const port = useMemo(
    () =>
      loading || error
        ? null
        : [...repos]
            .sort((a, b) => b.commitCount - a.commitCount)
            .map((repo) => ({
              id: repo.id,
              name: repo.name,
              language: repo.primaryLanguage ?? null,
              commits: repo.commitCount,
              week: (repo.activity7d ?? []).map((day) => day.commits),
            })),
    [repos, loading, error]
  );
  repoScene.useShare(port, loading);

  return (
    <Widget title={t("analytics.title")}>
      {loading ? (
        <div role="status" aria-busy="true">
          <span className="sr-only">{t("analytics.loading")}</span>
          <div aria-hidden="true" className="dash-wait h-96" />
        </div>
      ) : error ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              onClick={fetchRepos}
              className="nd-line nd-chip"
            >
              {t("actions.tryAgain")}
            </button>
          }
        >
          {error}
        </WidgetMessage>
      ) : (
        <RepoCarousel repos={repos} />
      )}
    </Widget>
  );
}
