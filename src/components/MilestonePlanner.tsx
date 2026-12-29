"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import {
  Target,
  Plus,
  Trash2,
  Copy,
  RefreshCw,
  TrendingUp,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

import { useFormatter, useTranslations } from "next-intl";
import { nativeSelectClass } from "@/components/ui/select";
import { parseGitHubRateLimit } from "@/lib/github-rate-limit-client";

interface Milestone {
  id: string;
  title: string;
  description: string;
  target_value: number;
  current_value: number;
  unit: string;
  target_date: string;
  created_at: string;
  category: "commits" | "streak" | "projects" | "custom";
  auto_sync: boolean;
  last_synced_at: string | null;
}

type MilestoneStatus = "completed" | "on-track" | "at-risk" | "behind";

// Keep these original values in storage regardless of the display locale.
const CATEGORY_OPTIONS = [
  { value: "commits", icon: "📝" },
  { value: "streak", icon: "🔥" },
  { value: "projects", icon: "🚀" },
  { value: "custom", icon: "🎯" },
] as const;

const DEFAULT_UNITS = {
  commits: "Commits",
  streak: "Streak Days",
  projects: "Projects",
  custom: "Custom",
} as const;
const dateStyle = { month: "short", day: "numeric", year: "numeric" } as const;

function getStatus(milestone: Milestone): MilestoneStatus {
  const progress = milestone.current_value / milestone.target_value;
  if (progress >= 1) return "completed";

  const now = Date.now();
  const created = new Date(milestone.created_at).getTime();
  const target = new Date(milestone.target_date).getTime();
  const totalDuration = target - created;
  const elapsed = now - created;
  const expectedProgress = totalDuration > 0 ? elapsed / totalDuration : 0;

  if (now > target) return "behind";
  if (progress >= expectedProgress * 0.9) return "on-track";
  if (progress >= expectedProgress * 0.6) return "at-risk";
  return "behind";
}

function getForecastDate(milestone: Milestone): Date | null {
  const { current_value, target_value, created_at } = milestone;
  if (current_value <= 0) return null;

  const elapsed = Date.now() - new Date(created_at).getTime();
  const rate = current_value / elapsed;
  const remaining = target_value - current_value;
  if (rate <= 0) return null;

  const msNeeded = remaining / rate;
  const date = new Date(Date.now() + msNeeded);
  return Number.isNaN(date.getTime()) ? null : date;
}

const STATUS_CONFIG: Record<
  MilestoneStatus,
  { color: string; icon: ReactNode }
> = {
  completed: {
    color: "#10b981",
    icon: <CheckCircle2 size={12} />,
  },
  "on-track": {
    color: "#6ba8ff",
    icon: <TrendingUp size={12} />,
  },
  "at-risk": {
    color: "#f59e0b",
    icon: <AlertTriangle size={12} />,
  },
  behind: { color: "#ef4444", icon: <Clock size={12} /> },
};

function StatusBadge({
  status,
  count,
}: {
  status: MilestoneStatus;
  count?: number;
}) {
  const t = useTranslations("milestonePlanner");
  const format = useFormatter();
  const config = STATUS_CONFIG[status];
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 font-pixel text-[10px] uppercase tracking-[0.1em]"
      style={{ background: `${config.color}22`, color: config.color }}
    >
      {config.icon} {t(`status.${status}`)}
      {count !== undefined && (
        <span className="tabular-nums">× {format.number(count)}</span>
      )}
    </span>
  );
}

export default function MilestonePlanner() {
  const t = useTranslations("milestonePlanner");
  const format = useFormatter();
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState<
    | "createError"
    | "updateError"
    | "deleteError"
    | "networkError"
    | "limitError"
    | "invalidDate"
    | null
  >(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    targetValue: "",
    currentValue: "0",
    unit: "",
    targetDate: "",
    category: "custom" as Milestone["category"],
    autoSync: false,
  });

  const loadMilestones = useCallback(async () => {
    try {
      const res = await fetch("/api/milestones");
      if (!res.ok) return;
      const data = await res.json();
      setMilestones(data.milestones ?? []);
    } catch {
      // silently ignore network errors on initial load
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadMilestones();
  }, [loadMilestones]);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setSyncError(null);
    setSyncNotice(null);
    try {
      const res = await fetch("/api/milestones/sync", { method: "POST" });
      if (!res.ok) {
        let errData: { error?: string } = {};
        try {
          errData = await res.json();
        } catch {
          errData = {};
        }
        if (res.status === 429) {
          // GitHub's limit comes with a code, not a message to show.
          const message = parseGitHubRateLimit(errData) ? null : errData.error;
          setSyncError(message ?? t("syncRateLimit"));
        } else if (res.status === 401) {
          setSyncError(t("syncUnauthorized"));
        } else if (res.status === 502) {
          setSyncError(t("syncBadGateway"));
        } else {
          setSyncError(t("syncError"));
        }
        return;
      }
      const data = (await res.json().catch(() => ({}))) as {
        updated?: number;
        skipped?: number;
      };
      await loadMilestones();
      const skipped = typeof data.skipped === "number" ? data.skipped : 0;
      if (skipped > 0) {
        setSyncNotice(t("syncPartial", { count: skipped }));
      }
    } catch {
      setSyncError(t("syncNetwork"));
    } finally {
      setSyncing(false);
    }
  }, [loadMilestones, t]);

  const handleAdd = useCallback(async () => {
    if (!form.title || !form.targetValue || !form.targetDate) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/milestones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: form.title,
          description: form.description,
          targetValue: Number(form.targetValue),
          currentValue: Number(form.currentValue) || 0,
          unit: form.unit || DEFAULT_UNITS[form.category],
          targetDate: form.targetDate,
          category: form.category,
          autoSync: form.category !== "custom" && form.autoSync,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        const message = (data as { error?: string }).error;
        if (
          res.status === 409 ||
          (typeof message === "string" &&
            message.startsWith("You can have at most "))
        ) {
          setError("limitError");
        } else if (message === "targetDate must be a valid date string") {
          setError("invalidDate");
        } else {
          setError("createError");
        }
        return;
      }
      const data = await res.json();
      setMilestones((prev) => [data.milestone, ...prev]);
      setForm({
        title: "",
        description: "",
        targetValue: "",
        currentValue: "0",
        unit: "",
        targetDate: "",
        category: "custom",
        autoSync: false,
      });
      setShowForm(false);
    } catch {
      setError("networkError");
    } finally {
      setSaving(false);
    }
  }, [form]);

  const handleIncrement = useCallback(
    async (id: string) => {
      const milestone = milestones.find((m) => m.id === id);
      if (
        !milestone ||
        milestone.auto_sync ||
        milestone.current_value >= milestone.target_value
      )
        return;
      const previousValue = milestone.current_value;
      const next = previousValue + 1;
      setError(null);
      setMilestones((prev) =>
        prev.map((m) => (m.id === id ? { ...m, current_value: next } : m))
      );

      const restoreValue = () => {
        setMilestones((prev) =>
          prev.map((m) =>
            m.id === id ? { ...m, current_value: previousValue } : m
          )
        );
      };

      try {
        const res = await fetch(`/api/milestones/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentValue: next }),
        });
        if (!res.ok) {
          restoreValue();
          setError("updateError");
          return;
        }
      } catch {
        restoreValue();
        setError("networkError");
      }
    },
    [milestones]
  );

  const handleToggleAutoSync = useCallback(
    async (id: string, nextValue: boolean) => {
      const milestone = milestones.find((m) => m.id === id);
      if (!milestone || milestone.category === "custom") return;
      const previous = milestone.auto_sync;
      setError(null);
      setMilestones((prev) =>
        prev.map((m) => (m.id === id ? { ...m, auto_sync: nextValue } : m))
      );

      const restore = () => {
        setMilestones((prev) =>
          prev.map((m) => (m.id === id ? { ...m, auto_sync: previous } : m))
        );
      };

      try {
        const res = await fetch(`/api/milestones/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ autoSync: nextValue }),
        });
        if (!res.ok) {
          restore();
          setError("updateError");
          return;
        }
        const data = (await res.json().catch(() => ({}))) as {
          milestone?: Partial<Milestone>;
        };
        if (data.milestone) {
          setMilestones((prev) =>
            prev.map((m) =>
              m.id === id ? ({ ...m, ...data.milestone } as Milestone) : m
            )
          );
        }
      } catch {
        restore();
        setError("networkError");
      }
    },
    [milestones]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      const index = milestones.findIndex((m) => m.id === id);
      if (index === -1) return;
      const deletedMilestone = milestones[index];

      setError(null);
      setMilestones((prev) => prev.filter((m) => m.id !== id));

      const restoreMilestone = () => {
        setMilestones((prev) => {
          if (prev.some((m) => m.id === id)) return prev;
          const next = [...prev];
          next.splice(Math.min(index, next.length), 0, deletedMilestone);
          return next;
        });
      };

      try {
        const res = await fetch(`/api/milestones/${id}`, { method: "DELETE" });
        if (!res.ok) {
          restoreMilestone();
          setError("deleteError");
          return;
        }
      } catch {
        restoreMilestone();
        setError("networkError");
      }
    },
    [milestones]
  );

  const handleDuplicate = useCallback(
    async (id: string) => {
      const milestone = milestones.find((m) => m.id === id);
      if (!milestone) return;
      setError(null);
      try {
        const res = await fetch("/api/milestones", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: t("copyTitle", { title: milestone.title }),
            description: milestone.description,
            targetValue: milestone.target_value,
            currentValue: milestone.current_value,
            unit: milestone.unit,
            targetDate: milestone.target_date,
            category: milestone.category,
          }),
        });
        if (res.ok) {
          const data = await res.json();
          setMilestones((prev) => [data.milestone, ...prev]);
        } else {
          setError("createError");
        }
      } catch {
        loadMilestones();
        setError("networkError");
      }
    },
    [milestones, loadMilestones, t]
  );

  const statusCounts = milestones.reduce(
    (acc, m) => {
      acc[getStatus(m)] = (acc[getStatus(m)] || 0) + 1;
      return acc;
    },
    {} as Record<string, number>
  );

  const fieldClass =
    "w-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]";
  const labelClass = "mb-1 block text-xs text-[var(--muted-foreground)]";
  const iconButton =
    "inline-flex h-7 min-w-7 items-center justify-center border border-[var(--border)] px-1.5 text-xs text-[var(--foreground)] transition-colors hover:bg-[var(--control)] disabled:cursor-not-allowed disabled:opacity-40";

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Target className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("title")}
          </h2>
          {milestones.length > 0 && (
            <span className="bg-[var(--control)] px-2 py-0.5 font-pixel text-[10px] text-[var(--accent)]">
              {format.number(milestones.length)}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={handleSync}
            disabled={syncing}
            className="px-btn px-btn-sm px-btn-ghost disabled:cursor-not-allowed disabled:opacity-60"
            aria-label={t("syncAriaLabel")}
          >
            <RefreshCw
              className={`h-3.5 w-3.5 ${syncing ? "animate-spin" : ""}`}
              aria-hidden="true"
            />
            {syncing ? t("syncing") : t("sync")}
          </button>
          <button
            type="button"
            onClick={() => setShowForm((v) => !v)}
            aria-expanded={showForm}
            className="px-btn px-btn-sm"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" /> {t("add")}
          </button>
        </div>
      </div>

      {/* Summary chips */}
      {milestones.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {Object.entries(statusCounts).map(([status, count]) => (
            <StatusBadge
              key={status}
              status={status as MilestoneStatus}
              count={count}
            />
          ))}
        </div>
      )}

      {/* Error message */}
      {error && (
        <p role="alert" className="mb-3 text-sm text-[var(--destructive)]">
          {t(error)}
        </p>
      )}
      {syncError && (
        <p role="alert" className="mb-3 text-sm text-[var(--destructive)]">
          {syncError}
        </p>
      )}
      {syncNotice && !syncError && (
        <p
          role="status"
          className="mb-3 text-sm text-[var(--muted-foreground)]"
        >
          {syncNotice}
        </p>
      )}

      {/* Add form */}
      {showForm && (
        <div className="mb-4 border-2 border-dashed border-[var(--border)] p-4">
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="milestone-title" className={labelClass}>
                {t("name")} *
              </label>
              <input
                id="milestone-title"
                name="title"
                type="text"
                autoComplete="off"
                value={form.title}
                onChange={(e) =>
                  setForm((f) => ({ ...f, title: e.target.value }))
                }
                placeholder={t("nameExample")}
                maxLength={100}
                aria-label={t("name")}
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="milestone-category" className={labelClass}>
                {t("category")}
              </label>
              <select
                id="milestone-category"
                name="category"
                aria-label={t("category")}
                value={form.category}
                onChange={(e) => {
                  const category = e.target.value as Milestone["category"];
                  setForm((f) => ({
                    ...f,
                    category,
                    autoSync: category === "custom" ? false : f.autoSync,
                  }));
                }}
                className={`${nativeSelectClass} w-full px-2.5 py-2 text-sm`}
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.icon} {t(`categories.${c.value}`)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="milestone-date" className={labelClass}>
                {t("targetDate")} *
              </label>
              <input
                id="milestone-date"
                name="targetDate"
                type="date"
                autoComplete="off"
                value={form.targetDate}
                onChange={(e) =>
                  setForm((f) => ({ ...f, targetDate: e.target.value }))
                }
                aria-label={t("targetDate")}
                className={fieldClass}
              />
            </div>
            {form.category !== "custom" && (
              <div className="sm:col-span-2">
                <label className="flex cursor-pointer items-start gap-2 text-xs text-[var(--muted-foreground)]">
                  <input
                    id="milestone-auto-sync"
                    name="autoSync"
                    type="checkbox"
                    checked={form.autoSync}
                    onChange={(e) =>
                      setForm((f) => ({ ...f, autoSync: e.target.checked }))
                    }
                    className="mt-0.5 h-4 w-4 accent-[var(--accent)]"
                  />
                  <span>
                    <span className="block font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--foreground)]">
                      {t("autoSyncLabel")}
                    </span>
                    <span className="block">{t("autoSyncHint")}</span>
                  </span>
                </label>
              </div>
            )}
            <div>
              <label htmlFor="milestone-target" className={labelClass}>
                {t("targetValue")} *
              </label>
              <input
                id="milestone-target"
                name="targetValue"
                type="number"
                inputMode="numeric"
                autoComplete="off"
                value={form.targetValue}
                onChange={(e) =>
                  setForm((f) => ({ ...f, targetValue: e.target.value }))
                }
                placeholder={format.number(100)}
                min={1}
                aria-label={t("targetValue")}
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="milestone-current" className={labelClass}>
                {t("currentValue")}
              </label>
              <input
                id="milestone-current"
                name="currentValue"
                type="number"
                inputMode="numeric"
                autoComplete="off"
                value={form.currentValue}
                onChange={(e) =>
                  setForm((f) => ({ ...f, currentValue: e.target.value }))
                }
                placeholder={format.number(0)}
                min={0}
                aria-label={t("currentValue")}
                className={fieldClass}
              />
            </div>
          </div>
          <div className="-m-1 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="px-btn px-btn-sm px-btn-ghost"
            >
              {t("cancel")}
            </button>
            <button
              type="button"
              onClick={handleAdd}
              disabled={saving}
              className="px-btn px-btn-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving ? t("saving") : t("add")}
            </button>
          </div>
        </div>
      )}

      {/* Milestone list */}
      {loading ? (
        <div className="py-8 text-center text-sm text-[var(--muted-foreground)]">
          {t("loading")}
        </div>
      ) : milestones.length === 0 ? (
        <div className="flex flex-col items-center py-8 text-center">
          <Target
            className="mb-2 h-8 w-8 text-[var(--muted-foreground)] opacity-40"
            aria-hidden="true"
          />
          <p className="text-sm text-[var(--muted-foreground)]">{t("empty")}</p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {milestones.map((m) => {
            const status = getStatus(m);
            const pct = Math.min(
              Math.round((m.current_value / m.target_value) * 100),
              100
            );
            const forecast = getForecastDate(m);
            const isExpanded = expanded === m.id;
            const statusColor = STATUS_CONFIG[status].color;

            return (
              <li
                key={m.id}
                className="border border-[var(--border)] bg-[var(--background)] px-4 py-3.5"
              >
                <div className="mb-2 flex flex-wrap items-start gap-2.5 sm:flex-nowrap sm:items-center">
                  <span className="text-lg" aria-hidden="true">
                    {CATEGORY_OPTIONS.find((c) => c.value === m.category)?.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--foreground)]">
                        {m.title}
                      </span>
                      <StatusBadge status={status} />
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                      <span>
                        {t("progress", {
                          current: format.number(m.current_value),
                          target: format.number(m.target_value),
                          unit:
                            m.unit === DEFAULT_UNITS[m.category]
                              ? t(`categories.${m.category}`)
                              : m.unit,
                          // Milestone targets are calendar dates, not local instants.
                          date: format.dateTime(new Date(m.target_date), {
                            ...dateStyle,
                            timeZone: "UTC",
                          }),
                        })}
                      </span>
                      {m.auto_sync && (
                        <span className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-pixel text-[9px] uppercase tracking-[0.08em] text-[var(--accent)]">
                          <span>{t("autoSynced")}</span>
                          {m.last_synced_at && (
                            <span className="font-sans normal-case tracking-normal text-[var(--muted-foreground)]">
                              {t("lastSynced", {
                                time: format.dateTime(
                                  new Date(m.last_synced_at),
                                  {
                                    ...dateStyle,
                                    hour: "numeric",
                                    minute: "2-digit",
                                  }
                                ),
                              })}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex w-full flex-wrap items-center gap-1 sm:w-auto">
                    {m.category !== "custom" && (
                      <label className="mr-1 inline-flex items-center gap-1.5 border border-[var(--border)] bg-[var(--control)] px-2 py-1 text-[10px] text-[var(--muted-foreground)]">
                        <input
                          type="checkbox"
                          checked={m.auto_sync}
                          onChange={(e) =>
                            handleToggleAutoSync(m.id, e.target.checked)
                          }
                          aria-label={t("autoSyncToggleLabel", {
                            title: m.title,
                          })}
                          className="h-3.5 w-3.5 accent-[var(--accent)]"
                        />
                        <span className="font-pixel uppercase tracking-[0.08em]">
                          {t("autoSync")}
                        </span>
                      </label>
                    )}
                    {!m.auto_sync && (
                      <button
                        type="button"
                        onClick={() => handleIncrement(m.id)}
                        disabled={status === "completed"}
                        aria-label={t("incrementLabel", {
                          title: m.title,
                          count: format.number(1),
                        })}
                        className={`${iconButton} font-pixel`}
                      >
                        {format.number(1, { signDisplay: "always" })}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setExpanded(isExpanded ? null : m.id)}
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded
                          ? t("hideDetails", { title: m.title })
                          : t("showDetails", { title: m.title })
                      }
                      className={iconButton}
                    >
                      {isExpanded ? (
                        <ChevronUp size={14} />
                      ) : (
                        <ChevronDown size={14} />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDuplicate(m.id)}
                      aria-label={t("duplicateLabel", { title: m.title })}
                      title={t("duplicate")}
                      className={iconButton}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      aria-label={t("deleteLabel", { title: m.title })}
                      className={`${iconButton} border-transparent text-[var(--destructive)]`}
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                </div>

                {/* Progress bar, segmented like the quest log */}
                <div
                  className="relative h-2.5 bg-[var(--control)]"
                  aria-hidden="true"
                >
                  <div
                    className="h-full transition-[width] duration-500"
                    style={{ width: `${pct}%`, background: statusColor }}
                  />
                  <span className="pointer-events-none absolute inset-0 bg-[repeating-linear-gradient(90deg,transparent_0_10px,var(--background)_10px_12px)]" />
                </div>
                <div className="mt-1 flex justify-between text-[11px] text-[var(--muted-foreground)]">
                  <span>
                    {t("complete", {
                      percent: format.number(pct / 100, { style: "percent" }),
                    })}
                  </span>
                  {forecast && status !== "completed" && (
                    <span>
                      {t("forecast", {
                        date: format.dateTime(forecast, dateStyle),
                      })}
                    </span>
                  )}
                </div>

                {/* Expanded details */}
                {isExpanded && (
                  <div className="mt-3 bg-[var(--control)] p-2.5 text-xs text-[var(--muted-foreground)]">
                    {m.description && <p className="mb-1.5">{m.description}</p>}
                    <p>
                      {t("created", {
                        date: format.dateTime(
                          new Date(m.created_at),
                          dateStyle
                        ),
                      })}
                    </p>
                    {status === "completed" && (
                      <p className="mt-1 font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--success)]">
                        ★ {t("achieved")}
                      </p>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
