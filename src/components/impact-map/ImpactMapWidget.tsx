"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Network, RefreshCw } from "lucide-react";
import { useAccount } from "@/components/AccountContext";
import { SkeletonBlock } from "@/components/WidgetSkeleton";
import ImpactMapGraph from "@/components/impact-map/ImpactMapGraph";
import ImpactMapInspector from "@/components/impact-map/ImpactMapInspector";
import {
  buildImpactGraph,
  DEFAULT_IMPACT_FILTERS,
  type ImpactContributionType,
  type ImpactFilters,
  type ImpactMapDataset,
  type ImpactNode,
  type ImpactTimeRange,
} from "@/lib/impact-map";

const TIME_RANGE_OPTIONS: Array<{ value: ImpactTimeRange; label: string }> = [
  { value: "30d", label: "Last 30 days" },
  { value: "90d", label: "Last 90 days" },
  { value: "180d", label: "Last 180 days" },
  { value: "365d", label: "Last 365 days" },
];

const TYPE_OPTIONS: Array<{ value: ImpactContributionType; label: string }> = [
  { value: "all", label: "All contributions" },
  { value: "merged_pr", label: "Merged PRs" },
  { value: "pr", label: "Pull requests" },
  { value: "review", label: "Code reviews" },
  { value: "issue", label: "Issues" },
  { value: "commit", label: "Commits" },
];

export default function ImpactMapWidget() {
  const { selectedAccount } = useAccount();
  const [dataset, setDataset] = useState<ImpactMapDataset | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [filters, setFilters] = useState<ImpactFilters>(DEFAULT_IMPACT_FILTERS);
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);

  const fetchImpactMap = useCallback(
    async (bypassCache = false) => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams();
        if (selectedAccount !== null) {
          params.set("accountId", selectedAccount);
        }
        if (bypassCache) {
          params.set("refresh", "1");
        }
        const qs = params.toString();
        const res = await fetch(`/api/metrics/impact-map${qs ? `?${qs}` : ""}`);
        if (res.status === 429) {
          throw new Error(
            "GitHub is rate limiting your account right now. Try again in a few minutes."
          );
        }
        if (!res.ok) {
          throw new Error("Could not load your Open-Source Impact Map.");
        }
        const json = (await res.json()) as ImpactMapDataset;
        setDataset(json);
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Could not load your Open-Source Impact Map."
        );
      } finally {
        setLoading(false);
      }
    },
    [selectedAccount]
  );

  useEffect(() => {
    void fetchImpactMap(false);
  }, [fetchImpactMap]);

  const graph = useMemo(() => {
    if (!dataset) return null;
    return buildImpactGraph(dataset, filters);
  }, [dataset, filters]);

  const selectedNode: ImpactNode | null = useMemo(() => {
    if (!graph || !selectedNodeId) return null;
    return graph.nodes.find((n) => n.id === selectedNodeId) ?? null;
  }, [graph, selectedNodeId]);

  const hasActiveFilters =
    filters.repository !== "all" ||
    filters.collaborator !== "all" ||
    filters.contributionType !== "all" ||
    filters.timeRange !== DEFAULT_IMPACT_FILTERS.timeRange;

  return (
    <section
      id="impact-map"
      aria-label="Open-Source Impact Map"
      className="px-frame min-w-0 bg-[var(--card)] p-4 sm:p-6"
    >
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-pixel flex items-center gap-2 text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            <Network
              className="h-4 w-4 text-[var(--accent)]"
              aria-hidden="true"
            />
            Open-Source Impact Map
          </h2>
          <p className="mt-1 text-xs text-[var(--muted-foreground)]">
            Explore your GitHub contribution network across repositories, pull
            requests, code reviews, issues, and collaborators.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void fetchImpactMap(true)}
          disabled={loading}
          aria-label="Refresh impact map"
          className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border)] bg-[var(--control)] px-3 py-1.5 text-xs font-medium text-[var(--card-foreground)] hover:bg-[var(--control-hover)] disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          Refresh
        </button>
      </div>

      {loading ? (
        <div role="status" aria-busy="true" className="space-y-4">
          <span className="sr-only">Loading Open-Source Impact Map</span>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {[1, 2, 3, 4, 5].map((i) => (
              <SkeletonBlock key={i} className="h-[68px]" />
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <SkeletonBlock className="h-[420px] lg:col-span-2" />
            <SkeletonBlock className="h-[420px]" />
          </div>
        </div>
      ) : error ? (
        <div className="rounded-lg border-2 border-red-500/40 p-4 text-sm">
          <p className="text-[var(--card-foreground)]">{error}</p>
          <button
            type="button"
            onClick={() => void fetchImpactMap(false)}
            className="px-btn mt-3"
          >
            Try again
          </button>
        </div>
      ) : graph ? (
        <div className="space-y-4">
          {dataset?.partial && dataset.note ? (
            <div
              role="note"
              className="rounded-md border border-[var(--warning)]/40 bg-[var(--warning)]/10 px-3 py-2 text-xs text-[var(--card-foreground)]"
            >
              {dataset.note}
            </div>
          ) : null}

          {/* Summary Metrics */}
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
            <div className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] p-3">
              <p className="text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Repositories
              </p>
              <p className="mt-1 text-lg font-bold text-[var(--card-foreground)]">
                {graph.summary.totalRepositories}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] p-3">
              <p className="text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Collaborators
              </p>
              <p className="mt-1 text-lg font-bold text-[var(--card-foreground)]">
                {graph.summary.uniqueCollaborators}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] p-3">
              <p className="text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Contributions
              </p>
              <p className="mt-1 text-lg font-bold text-[var(--card-foreground)]">
                {graph.summary.totalContributions.toLocaleString()}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] p-3">
              <p className="text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Most active repo
              </p>
              <p
                className="mt-1 truncate text-sm font-semibold text-[var(--card-foreground)]"
                title={graph.summary.mostActiveRepository?.nameWithOwner}
              >
                {graph.summary.mostActiveRepository
                  ? graph.summary.mostActiveRepository.nameWithOwner
                  : "—"}
              </p>
            </div>
            <div className="col-span-2 rounded-lg border border-[var(--border)] bg-[var(--card-muted)] p-3 sm:col-span-1">
              <p className="text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
                Top collaborator
              </p>
              <p
                className="mt-1 truncate text-sm font-semibold text-[var(--card-foreground)]"
                title={graph.summary.mostFrequentCollaboration?.login}
              >
                {graph.summary.mostFrequentCollaboration
                  ? `@${graph.summary.mostFrequentCollaboration.login}`
                  : "—"}
              </p>
            </div>
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-end gap-3 rounded-lg border border-[var(--border)] bg-[var(--card-muted)] p-3">
            <label className="flex min-w-[150px] flex-1 flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">Repository</span>
              <select
                aria-label="Filter by repository"
                value={filters.repository}
                onChange={(e) => {
                  setSelectedNodeId(null);
                  setFilters((f) => ({ ...f, repository: e.target.value }));
                }}
                className="rounded-md border border-[var(--border)] bg-[var(--control)] px-2.5 py-1.5 text-xs text-[var(--card-foreground)]"
              >
                <option value="all">All repositories</option>
                {graph.availableRepositories.map((r) => (
                  <option key={r.nameWithOwner} value={r.nameWithOwner}>
                    {r.nameWithOwner} ({r.count})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex min-w-[150px] flex-1 flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">
                Collaborator
              </span>
              <select
                aria-label="Filter by collaborator"
                value={filters.collaborator}
                onChange={(e) => {
                  setSelectedNodeId(null);
                  setFilters((f) => ({ ...f, collaborator: e.target.value }));
                }}
                className="rounded-md border border-[var(--border)] bg-[var(--control)] px-2.5 py-1.5 text-xs text-[var(--card-foreground)]"
              >
                <option value="all">All collaborators</option>
                {graph.availableCollaborators.map((c) => (
                  <option key={c.login} value={c.login}>
                    @{c.login} ({c.count})
                  </option>
                ))}
              </select>
            </label>

            <label className="flex min-w-[150px] flex-1 flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">
                Contribution type
              </span>
              <select
                aria-label="Filter by contribution type"
                value={filters.contributionType}
                onChange={(e) => {
                  setSelectedNodeId(null);
                  setFilters((f) => ({
                    ...f,
                    contributionType: e.target.value as ImpactContributionType,
                  }));
                }}
                className="rounded-md border border-[var(--border)] bg-[var(--control)] px-2.5 py-1.5 text-xs text-[var(--card-foreground)]"
              >
                {TYPE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex min-w-[130px] flex-1 flex-col gap-1 text-xs">
              <span className="text-[var(--muted-foreground)]">
                Time period
              </span>
              <select
                aria-label="Filter by time period"
                value={filters.timeRange}
                onChange={(e) => {
                  setSelectedNodeId(null);
                  setFilters((f) => ({
                    ...f,
                    timeRange: e.target.value as ImpactTimeRange,
                  }));
                }}
                className="rounded-md border border-[var(--border)] bg-[var(--control)] px-2.5 py-1.5 text-xs text-[var(--card-foreground)]"
              >
                {TIME_RANGE_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </label>

            {hasActiveFilters ? (
              <button
                type="button"
                onClick={() => {
                  setSelectedNodeId(null);
                  setFilters(DEFAULT_IMPACT_FILTERS);
                }}
                className="rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--card-foreground)] hover:bg-[var(--control)]"
              >
                Reset filters
              </button>
            ) : null}
          </div>

          {/* Graph + Inspector */}
          {graph.nodes.length === 0 ? (
            <div className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--card-muted)]/50 p-8 text-center">
              <p className="text-sm font-medium text-[var(--card-foreground)]">
                No contributions match these filters
              </p>
              <p className="mt-1 text-xs text-[var(--muted-foreground)]">
                {hasActiveFilters
                  ? "Try expanding the time period or resetting your filters."
                  : "Once you open pull requests, review code, or commit to repositories on GitHub, your impact network will appear here."}
              </p>
              {hasActiveFilters ? (
                <button
                  type="button"
                  onClick={() => setFilters(DEFAULT_IMPACT_FILTERS)}
                  className="px-btn mt-3"
                >
                  Reset filters
                </button>
              ) : null}
            </div>
          ) : (
            <div className="grid gap-4 lg:grid-cols-3">
              <div className="min-w-0 lg:col-span-2">
                <ImpactMapGraph
                  nodes={graph.nodes}
                  edges={graph.edges}
                  selectedNodeId={selectedNodeId}
                  onSelectNode={(node) => setSelectedNodeId(node?.id ?? null)}
                />
              </div>
              <div className="min-w-0">
                <ImpactMapInspector
                  selectedNode={selectedNode}
                  events={graph.filteredEvents}
                  onClose={() => setSelectedNodeId(null)}
                  onSelectNodeById={(id) => setSelectedNodeId(id)}
                />
              </div>
            </div>
          )}
        </div>
      ) : null}
    </section>
  );
}
