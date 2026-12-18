"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowRight, Network } from "lucide-react";
import Link from "@/components/Link";
import { useAccount } from "@/components/AccountContext";
import { SkeletonBlock } from "@/components/WidgetSkeleton";
import {
  buildImpactGraph,
  DEFAULT_IMPACT_FILTERS,
  type ImpactMapDataset,
} from "@/lib/impact-map";

export default function ImpactMapDashboardCard() {
  const { selectedAccount } = useAccount();
  const [dataset, setDataset] = useState<ImpactMapDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      if (selectedAccount !== null) {
        params.set("accountId", selectedAccount);
      }
      const qs = params.toString();
      const res = await fetch(`/api/metrics/impact-map${qs ? `?${qs}` : ""}`);
      if (!res.ok) {
        throw new Error("Unable to load impact summary");
      }
      setDataset((await res.json()) as ImpactMapDataset);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load impact summary"
      );
    } finally {
      setLoading(false);
    }
  }, [selectedAccount]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = useMemo(() => {
    if (!dataset) return null;
    return buildImpactGraph(dataset, DEFAULT_IMPACT_FILTERS).summary;
  }, [dataset]);

  return (
    <section
      aria-label="Open-Source Impact Map summary"
      className="px-frame bg-[var(--card)] p-4 sm:p-5"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="font-pixel flex items-center gap-2 text-xs uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          <Network
            className="h-4 w-4 text-[var(--accent)]"
            aria-hidden="true"
          />
          Impact Map
        </h2>
        <Link
          href="/dashboard/repositories#impact-map"
          className="inline-flex items-center gap-1 text-xs font-medium text-[var(--accent)] hover:underline"
        >
          Explore map
          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <div role="status" aria-busy="true" className="space-y-2.5">
          <span className="sr-only">Loading Impact Map summary</span>
          <div className="grid grid-cols-3 gap-2">
            <SkeletonBlock className="h-14" />
            <SkeletonBlock className="h-14" />
            <SkeletonBlock className="h-14" />
          </div>
          <SkeletonBlock className="h-10" />
        </div>
      ) : error ? (
        <div className="rounded border border-[var(--border)] bg-[var(--card-muted)] p-3 text-xs text-[var(--muted-foreground)]">
          <p>{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-2 font-medium text-[var(--accent)] hover:underline"
          >
            Try again
          </button>
        </div>
      ) : summary ? (
        <div className="space-y-3">
          <div className="grid grid-cols-3 gap-2">
            <div className="rounded border border-[var(--border)] bg-[var(--card-muted)] p-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Repos
              </p>
              <p className="mt-0.5 text-base font-bold text-[var(--card-foreground)]">
                {summary.totalRepositories}
              </p>
            </div>
            <div className="rounded border border-[var(--border)] bg-[var(--card-muted)] p-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Collabs
              </p>
              <p className="mt-0.5 text-base font-bold text-[var(--card-foreground)]">
                {summary.uniqueCollaborators}
              </p>
            </div>
            <div className="rounded border border-[var(--border)] bg-[var(--card-muted)] p-2.5">
              <p className="text-[10px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Activity
              </p>
              <p className="mt-0.5 text-base font-bold text-[var(--card-foreground)]">
                {summary.totalContributions.toLocaleString()}
              </p>
            </div>
          </div>

          <div className="flex flex-col gap-1 rounded border border-[var(--border)] bg-[var(--card-muted)] px-3 py-2 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted-foreground)]">Top repo</span>
              <span className="truncate font-medium text-[var(--card-foreground)]">
                {summary.mostActiveRepository?.nameWithOwner ?? "—"}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-[var(--muted-foreground)]">
                Top collaborator
              </span>
              <span className="truncate font-medium text-[var(--card-foreground)]">
                {summary.mostFrequentCollaboration
                  ? `@${summary.mostFrequentCollaboration.login}`
                  : "—"}
              </span>
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}
