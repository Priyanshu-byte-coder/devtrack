"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import Link from "@/components/Link";
import type { JiraIssue } from "@/lib/jira-utils";

interface JiraMetrics {
  total: number;
  toDo: number;
  inProgress: number;
  done: number;
  avgTimeToClose: number | null;
}

interface JiraPayload {
  metrics: JiraMetrics;
  recentIssues: JiraIssue[];
}

type State =
  | { kind: "loading" }
  | { kind: "ready"; data: JiraPayload }
  | { kind: "notConnected" }
  | { kind: "error" };

export default function JiraWidget() {
  const t = useTranslations("jiraWidget");
  const [state, setState] = useState<State>({ kind: "loading" });

  const load = useCallback(async () => {
    setState({ kind: "loading" });
    try {
      const res = await fetch("/api/integrations/jira");
      // 404 means "No Jira account connected" (credentials route contract).
      // A 200 without metrics comes from e2e mocks that stub this route with
      // null/{}; treat both as not connected instead of crashing.
      if (res.status === 404) {
        setState({ kind: "notConnected" });
        return;
      }
      if (!res.ok) throw new Error("API error");
      const payload = (await res.json()) as JiraPayload | null;
      if (!payload?.metrics) {
        setState({ kind: "notConnected" });
        return;
      }
      setState({ kind: "ready", data: payload });
    } catch {
      setState({ kind: "error" });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="mb-4">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {t("description")}
        </p>
      </div>

      {state.kind === "loading" ? (
        <div role="status" aria-busy="true" className="space-y-3">
          <span className="sr-only">{t("loading")}</span>
          {[1, 2, 3].map((i) => (
            <div
              key={i}
              aria-hidden="true"
              className="h-16 rounded-lg skeleton-shimmer"
            />
          ))}
        </div>
      ) : state.kind === "error" ? (
        <div className="rounded-lg border border-destructive/20 bg-destructive/10 p-4 text-sm text-[var(--destructive)]">
          <p>{t("failedToLoad")}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="mt-3 rounded-md border border-destructive/30 px-3 py-1.5 text-xs font-medium text-[var(--destructive)] transition-colors hover:bg-destructive/10"
          >
            {t("retry")}
          </button>
        </div>
      ) : state.kind === "notConnected" ? (
        <p className="rounded-lg border border-dashed border-[var(--border)] bg-[var(--card-muted)] p-4 text-sm text-[var(--muted-foreground)]">
          {t("notConnected")}{" "}
          <Link
            href="/dashboard/settings"
            className="font-medium text-[var(--accent)] underline"
          >
            {t("connectInSettings")}
          </Link>
        </p>
      ) : (
        <div className="space-y-4">
          <dl className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            {(
              [
                ["total", state.data.metrics.total],
                ["toDo", state.data.metrics.toDo],
                ["inProgress", state.data.metrics.inProgress],
                ["done", state.data.metrics.done],
                ["avgTimeToClose", state.data.metrics.avgTimeToClose ?? "—"],
              ] as const
            ).map(([label, value]) => (
              <div
                key={label}
                className="rounded-lg border border-[var(--border)] bg-[var(--control)] p-3"
              >
                <dt className="text-xs text-[var(--muted-foreground)]">
                  {t(label)}
                </dt>
                <dd className="mt-1 text-lg font-semibold text-[var(--card-foreground)]">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {state.data.recentIssues.length === 0 ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              {t("noIssues")}
            </p>
          ) : (
            <ul className="space-y-2">
              {state.data.recentIssues.map((issue) => (
                <li
                  key={issue.key}
                  className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--control)] px-3 py-2 text-sm"
                >
                  <span className="font-semibold text-[var(--card-foreground)]">
                    {issue.key}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[var(--muted-foreground)]">
                    {issue.summary}
                  </span>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {issue.status} · {issue.priority}
                    {issue.assignee ? ` · ${issue.assignee}` : ""}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
