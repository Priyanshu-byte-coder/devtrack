"use client";

import { useState, useEffect, useCallback, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  Target,
  Plus,
  Trash2,
  Copy,
  TrendingUp,
  Clock,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
} from "lucide-react";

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
}

type MilestoneStatus = "completed" | "on-track" | "at-risk" | "behind";

const CATEGORY_OPTIONS = [
  { value: "commits", labelKey: "categoryCommits", icon: "📝" },
  { value: "streak", labelKey: "categoryStreak", icon: "🔥" },
  { value: "projects", labelKey: "categoryProjects", icon: "🚀" },
  { value: "custom", labelKey: "categoryCustom", icon: "🎯" },
];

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

function getForecastDate(milestone: Milestone, locale: string): string | null {
  const { current_value, target_value, created_at } = milestone;
  if (current_value <= 0) return null;

  const elapsed = Date.now() - new Date(created_at).getTime();
  const rate = current_value / elapsed;
  const remaining = target_value - current_value;
  if (rate <= 0) return null;

  const msNeeded = remaining / rate;
  const forecastDate = new Date(Date.now() + msNeeded);
  return forecastDate.toLocaleDateString(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function StatusBadge({
  status,
  count,
  label,
  color,
  icon,
}: {
  status: MilestoneStatus;
  count?: number;
  label: string;
  color: string;
  icon: ReactNode;
}) {
  return (
    <span
      className="inline-flex items-center gap-1 px-2 py-0.5 font-pixel text-[10px] uppercase tracking-[0.1em]"
      style={{ background: `${color}22`, color }}
    >
      {icon} {label}
      {count !== undefined && <span className="tabular-nums">× {count}</span>}
    </span>
  );
}

export default function MilestonePlanner() {
  const t = useTranslations("goals");
  const locale = useLocale();

  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({
    title: "",
    description: "",
    targetValue: "",
    currentValue: "0",
    unit: "",
    targetDate: "",
    category: "custom" as Milestone["category"],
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
          unit:
            form.unit ||
            (form.category === "commits"
              ? t("milestones.categoryCommits")
              : form.category === "streak"
                ? t("milestones.categoryStreak")
                : form.category === "projects"
                  ? t("milestones.categoryProjects")
                  : t("milestones.categoryCustom")) ||
            t("milestones.unitsFallback"),
          targetDate: form.targetDate,
          category: form.category,
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setError(
          (data as { error?: string }).error ?? t("milestones.failedToCreate")
        );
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
      });
      setShowForm(false);
    } catch {
      setError(t("milestones.networkError"));
    } finally {
      setSaving(false);
    }
  }, [form, t]);

  const handleIncrement = useCallback(
    async (id: string) => {
      const milestone = milestones.find((m) => m.id === id);
      if (!milestone || milestone.current_value >= milestone.target_value)
        return;
      const next = milestone.current_value + 1;
      setMilestones((prev) =>
        prev.map((m) => (m.id === id ? { ...m, current_value: next } : m))
      );
      try {
        await fetch(`/api/milestones/${id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ currentValue: next }),
        });
      } catch {
        setMilestones((prev) =>
          prev.map((m) =>
            m.id === id ? { ...m, current_value: milestone.current_value } : m
          )
        );
      }
    },
    [milestones]
  );

  const handleDelete = useCallback(
    async (id: string) => {
      setMilestones((prev) => prev.filter((m) => m.id !== id));
      try {
        await fetch(`/api/milestones/${id}`, { method: "DELETE" });
      } catch {
        loadMilestones();
      }
    },
    [loadMilestones]
  );

  const handleDuplicate = useCallback(
    async (id: string) => {
      const milestone = milestones.find((m) => m.id === id);
      if (!milestone) return;
      try {
        const res = await fetch("/api/milestones", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: `${milestone.title} ${t("milestones.copySuffix")}`,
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
        }
      } catch {
        loadMilestones();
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

  const statusConfig: Record<
    MilestoneStatus,
    { label: string; color: string; icon: ReactNode }
  > = {
    completed: {
      label: t("milestones.completed"),
      color: "#10b981",
      icon: <CheckCircle2 size={12} />,
    },
    "on-track": {
      label: t("milestones.onTrack"),
      color: "#6ba8ff",
      icon: <TrendingUp size={12} />,
    },
    "at-risk": {
      label: t("milestones.atRisk"),
      color: "#f59e0b",
      icon: <AlertTriangle size={12} />,
    },
    behind: {
      label: t("milestones.behind"),
      color: "#ef4444",
      icon: <Clock size={12} />,
    },
  };

  const getCategoryLabel = (categoryVal: string) => {
    switch (categoryVal) {
      case "commits":
        return t("milestones.categoryCommits");
      case "streak":
        return t("milestones.categoryStreak");
      case "projects":
        return t("milestones.categoryProjects");
      case "custom":
        return t("milestones.categoryCustom");
      default:
        return categoryVal;
    }
  };

  const fieldClass =
    "w-full border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-sm text-[var(--foreground)] focus:outline-none focus:ring-2 focus:ring-[var(--focus-ring)]";
  const labelClass = "mb-1 block text-xs text-[var(--muted-foreground)]";
  const iconButton =
    "inline-flex h-7 min-w-7 items-center justify-center border border-[var(--border)] px-1.5 text-xs text-[var(--foreground)] transition-colors hover:bg-[var(--control)] disabled:cursor-not-allowed disabled:opacity-40";
  const dueLabel = (date: string) => {
    const dStr = new Date(date).toLocaleDateString(locale, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
    return t("milestones.dueLabel", { date: dStr });
  };

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      {/* Header */}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Target className="h-5 w-5 text-[var(--accent)]" aria-hidden="true" />
          <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
            {t("milestones.title")}
          </h2>
          {milestones.length > 0 && (
            <span className="bg-[var(--control)] px-2 py-0.5 font-pixel text-[10px] text-[var(--accent)]">
              {milestones.length}
            </span>
          )}
        </div>
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          aria-expanded={showForm}
          className="px-btn px-btn-sm"
        >
          <Plus className="h-3.5 w-3.5" aria-hidden="true" />{" "}
          {t("milestones.addMilestoneBtn")}
        </button>
      </div>

      {/* Summary chips */}
      {milestones.length > 0 && (
        <div className="mb-4 flex flex-wrap gap-2">
          {Object.entries(statusCounts).map(([status, count]) => {
            const config = statusConfig[status as MilestoneStatus];
            return (
              <StatusBadge
                key={status}
                status={status as MilestoneStatus}
                count={count}
                label={config.label}
                color={config.color}
                icon={config.icon}
              />
            );
          })}
        </div>
      )}

      {/* Error message */}
      {error && (
        <p role="alert" className="mb-3 text-sm text-[var(--destructive)]">
          {error}
        </p>
      )}

      {/* Add form */}
      {showForm && (
        <div className="mb-4 border-2 border-dashed border-[var(--border)] p-4">
          <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label htmlFor="milestone-title" className={labelClass}>
                {t("milestones.formTitle")}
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
                placeholder={t("milestones.formTitlePlaceholder")}
                maxLength={100}
                aria-label={t("milestones.formTitle")}
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="milestone-category" className={labelClass}>
                {t("milestones.formCategory")}
              </label>
              <select
                id="milestone-category"
                name="category"
                aria-label={t("milestones.formCategory")}
                value={form.category}
                onChange={(e) =>
                  setForm((f) => ({
                    ...f,
                    category: e.target.value as Milestone["category"],
                  }))
                }
                className={fieldClass}
              >
                {CATEGORY_OPTIONS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.icon} {getCategoryLabel(c.value)}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="milestone-date" className={labelClass}>
                {t("milestones.formTargetDate")}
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
                aria-label={t("milestones.formTargetDate")}
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="milestone-target" className={labelClass}>
                {t("milestones.formTargetValue")}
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
                placeholder="100"
                min={1}
                aria-label="Target value"
                className={fieldClass}
              />
            </div>
            <div>
              <label htmlFor="milestone-current" className={labelClass}>
                {t("milestones.formCurrentValue")}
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
                placeholder="0"
                min={0}
                aria-label="Current value"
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
              {t("actions.cancel")}
            </button>
            <button
              type="button"
              onClick={handleAdd}
              disabled={saving}
              className="px-btn px-btn-sm disabled:cursor-not-allowed disabled:opacity-60"
            >
              {saving
                ? t("milestones.saving")
                : t("milestones.addMilestoneBtn")}
            </button>
          </div>
        </div>
      )}

      {/* Milestone list */}
      {loading ? (
        <div className="py-8 text-center text-sm text-[var(--muted-foreground)]">
          {t("milestones.loading")}
        </div>
      ) : milestones.length === 0 ? (
        <div className="flex flex-col items-center py-8 text-center">
          <Target
            className="mb-2 h-8 w-8 text-[var(--muted-foreground)] opacity-40"
            aria-hidden="true"
          />
          <p className="text-sm text-[var(--muted-foreground)]">
            {t("milestones.empty")}
          </p>
        </div>
      ) : (
        <ul className="flex flex-col gap-2.5">
          {milestones.map((m) => {
            const status = getStatus(m);
            const pct = Math.min(
              Math.round((m.current_value / m.target_value) * 100),
              100
            );
            const forecast = getForecastDate(m, locale);
            const isExpanded = expanded === m.id;
            const config = statusConfig[status];
            const statusColor = config.color;

            return (
              <li
                key={m.id}
                className="border border-[var(--border)] bg-[var(--background)] px-4 py-3.5"
              >
                <div className="mb-2 flex items-center gap-2.5">
                  <span className="text-lg" aria-hidden="true">
                    {CATEGORY_OPTIONS.find((c) => c.value === m.category)?.icon}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-[var(--foreground)]">
                        {m.title}
                      </span>
                      <StatusBadge
                        status={status}
                        label={config.label}
                        color={config.color}
                        icon={config.icon}
                      />
                    </div>
                    <div className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                      {m.current_value}/{m.target_value} {m.unit} ·{" "}
                      {dueLabel(m.target_date)}
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button
                      type="button"
                      onClick={() => handleIncrement(m.id)}
                      disabled={status === "completed"}
                      aria-label={t("milestones.addOneAria", {
                        title: m.title,
                      })}
                      className={`${iconButton} font-pixel`}
                    >
                      +1
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpanded(isExpanded ? null : m.id)}
                      aria-expanded={isExpanded}
                      aria-label={
                        isExpanded
                          ? t("milestones.hideDetailsAria", { title: m.title })
                          : t("milestones.showDetailsAria", { title: m.title })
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
                      aria-label={t("milestones.duplicateAria", {
                        title: m.title,
                      })}
                      title={t("milestones.duplicateTitle")}
                      className={iconButton}
                    >
                      <Copy size={14} />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(m.id)}
                      aria-label={t("milestones.deleteAria", {
                        title: m.title,
                      })}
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
                  <span>{t("milestones.completePct", { pct })}</span>
                  {forecast && status !== "completed" && (
                    <span>
                      {t("milestones.forecastLabel", { date: forecast })}
                    </span>
                  )}
                </div>

                {/* Expanded details */}
                {isExpanded && (
                  <div className="mt-3 bg-[var(--control)] p-2.5 text-xs text-[var(--muted-foreground)]">
                    {m.description && <p className="mb-1.5">{m.description}</p>}
                    <p>
                      {t("milestones.createdLabel", {
                        date: new Date(m.created_at).toLocaleDateString(locale),
                      })}
                    </p>
                    {status === "completed" && (
                      <p className="mt-1 font-pixel text-[10px] uppercase tracking-[0.12em] text-[var(--success)]">
                        {t("milestones.achievedBadge")}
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
