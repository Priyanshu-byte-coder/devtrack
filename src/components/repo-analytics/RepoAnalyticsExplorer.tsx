"use client";
import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import RepoCarousel from "./RepoCarousel";
import { ExplorerRepoCardData } from "@/lib/repo-analytics-types";
import { SkeletonBlock } from "@/components/WidgetSkeleton";
import { useAccount } from "@/components/AccountContext";

export default function RepoAnalyticsExplorer() {
  const t = useTranslations("repositories");
  const { selectedAccount } = useAccount();
  const [repos, setRepos] = useState<ExplorerRepoCardData[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams();
    if (selectedAccount !== null) {
      params.set("accountId", selectedAccount);
    }
    const query = params.toString();
    fetch(`/api/metrics/repo-explorer${query ? `?${query}` : ""}`, { signal })
      .then((res) => {
        if (res.status === 429)
          throw new Error(
            "GitHub is rate limiting your account right now. Try again in a few minutes."
          );
        if (!res.ok)
          throw new Error("Could not load your repositories right now.");
        return res.json();
      })
      .then((json: { repos?: ExplorerRepoCardData[] }) => {
        if (!signal.aborted) setRepos(json.repos ?? []);
      })
      .catch((err: Error) => {
        if (!signal.aborted) setError(err.message);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [selectedAccount, retryCount]);

  return (
    <section className="px-frame min-w-0 bg-[var(--card)] p-4 sm:p-6">
      <div className="mb-4">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          {t("analytics.title")}
        </h2>
        <p className="mt-1 text-xs text-[var(--muted-foreground)]">
          {t("analytics.description")}
        </p>
      </div>

      {loading ? (
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">{t("analytics.loading")}</span>
          <div className="grid grid-cols-3 gap-3">
            {[1, 2, 3].map((i) => (
              <SkeletonBlock key={i} className="h-[72px]" />
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {[1, 2, 3].map((i) => (
              <SkeletonBlock key={i} className="h-64" />
            ))}
          </div>
        </div>
      ) : error ? (
        <div className="border-2 border-red-500/40 p-4 text-sm">
          <p className="text-[var(--card-foreground)]">{error}</p>
          <button
            type="button"
            onClick={() => setRetryCount((count) => count + 1)}
            className="px-btn mt-3"
          >
            {t("actions.tryAgain")}
          </button>
        </div>
      ) : (
        <RepoCarousel repos={repos} />
      )}
    </section>
  );
}
