"use client";

import { useState, useEffect, useCallback } from "react";
import { Plus, Trash2, Copy, ChevronDown, ChevronUp } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import { Field } from "@/components/settings/SettingsParts";
import "@/components/settings/settings.css";
import "@/components/dashboard/parts.css";
import "@/components/dashboard/goals/goals.css";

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

// Keep these original values in storage regardless of the display locale.
const CATEGORY_OPTIONS = ["commits", "streak", "projects", "custom"] as const;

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

const STATUS_COLORS: Record<MilestoneStatus, string> = {
  completed: "var(--c-green)",
  "on-track": "var(--c-cyan)",
  "at-risk": "var(--c-gold)",
  behind: "var(--c-red)",
};

export default function MilestonePlanner() {
  const t = useTranslations("milestonePlanner");
  const format = useFormatter();
  const [milestones, setMilestones] = useState<Milestone[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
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
    setLoading(true);
    setLoadFailed(false);
    try {
      const res = await fetch("/api/milestones");
      if (!res.ok) throw new Error("Failed to load milestones");
      const data = await res.json();
      setMilestones(data.milestones ?? []);
    } catch {
      setLoadFailed(true);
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
          unit: form.unit || DEFAULT_UNITS[form.category],
          targetDate: form.targetDate,
          category: form.category,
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
      if (!milestone || milestone.current_value >= milestone.target_value)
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

  return (
    <Widget
      title={
        <>
          <span>{t("title")}</span>
          {milestones.length > 0 && (
            <span className="dash-ink ml-3 [--ink:var(--c-purple)]">
              {format.number(milestones.length)}
            </span>
          )}
        </>
      }
      tone="var(--c-purple)"
      controls={
        <button
          type="button"
          onClick={() => setShowForm((v) => !v)}
          aria-expanded={showForm}
          className="nd-btn nd-btn-alt"
          style={{ ["--line" as string]: "var(--c-purple)" }}
        >
          <Plus className="h-5 w-5" aria-hidden="true" /> {t("add")}
        </button>
      }
    >
      {milestones.length > 0 && (
        <p className="dash-tags mb-4">
          {Object.entries(statusCounts).map(([status, count]) => (
            <span key={status}>
              <b
                className="dash-ink"
                style={{
                  ["--ink" as string]: STATUS_COLORS[status as MilestoneStatus],
                }}
              >
                {format.number(count)}
              </b>{" "}
              {t(`status.${status}`)}
            </span>
          ))}
        </p>
      )}

      {error && (
        <p role="alert" className="dash-alert">
          {t(error)}
        </p>
      )}

      {showForm && (
        <div
          className="nd-panel dash-form mb-8"
          style={{ ["--line" as string]: "var(--c-purple)" }}
        >
          <Field
            label={`${t("name")} *`}
            htmlFor="milestone-title"
            className="wide"
          >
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
            />
          </Field>
          <Field label={t("category")} htmlFor="milestone-category">
            <select
              id="milestone-category"
              name="category"
              aria-label={t("category")}
              value={form.category}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  category: e.target.value as Milestone["category"],
                }))
              }
            >
              {CATEGORY_OPTIONS.map((value) => (
                <option key={value} value={value}>
                  {t(`categories.${value}`)}
                </option>
              ))}
            </select>
          </Field>
          <Field label={`${t("targetDate")} *`} htmlFor="milestone-date">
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
            />
          </Field>
          <Field label={`${t("targetValue")} *`} htmlFor="milestone-target">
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
            />
          </Field>
          <Field label={t("currentValue")} htmlFor="milestone-current">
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
            />
          </Field>
          <div className="wide nd-row">
            <button
              type="button"
              onClick={handleAdd}
              disabled={saving}
              className="nd-btn"
            >
              {saving ? t("saving") : t("add")}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="nd-btn nd-btn-alt"
            >
              {t("cancel")}
            </button>
          </div>
        </div>
      )}

      {loading ? (
        <div role="status">
          <span className="sr-only">{t("loading")}</span>
          <div aria-hidden="true" className="dash-wait h-32" />
        </div>
      ) : loadFailed && milestones.length === 0 ? (
        <WidgetMessage
          error
          action={
            <button
              type="button"
              className="nd-btn nd-btn-alt"
              onClick={() => void loadMilestones()}
            >
              {t("retry")}
            </button>
          }
        >
          {t("loadError")}
        </WidgetMessage>
      ) : milestones.length === 0 ? (
        <p className="py-2 text-xl">{t("empty")}</p>
      ) : (
        <ul className="dash-items">
          {milestones.map((m) => {
            const status = getStatus(m);
            const pct = Math.min(
              Math.round((m.current_value / m.target_value) * 100),
              100
            );
            const forecast = getForecastDate(m);
            const isExpanded = expanded === m.id;

            return (
              <li
                key={m.id}
                className="goal-row"
                style={{ ["--tone" as string]: STATUS_COLORS[status] }}
              >
                <div className="min-w-0">
                  <p className="dash-name">{m.title}</p>
                  <div className="dash-tags">
                    <b className="dash-ink [--ink:var(--tone)]">
                      {t(`status.${status}`)}
                    </b>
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
                    {m.unit !== DEFAULT_UNITS[m.category] && (
                      <span>{t(`categories.${m.category}`)}</span>
                    )}
                    {forecast && status !== "completed" && (
                      <span>
                        {t("forecast", {
                          date: format.dateTime(forecast, dateStyle),
                        })}
                      </span>
                    )}
                  </div>
                </div>
                <p className="dash-count">
                  {t("complete", {
                    percent: format.number(pct / 100, { style: "percent" }),
                  })}
                </p>
                <div className="dash-meter" aria-hidden="true">
                  <span style={{ width: `${pct}%` }} />
                </div>
                <div className="nd-row">
                  <button
                    type="button"
                    onClick={() => handleIncrement(m.id)}
                    disabled={status === "completed"}
                    aria-label={t("incrementLabel", {
                      title: m.title,
                      count: format.number(1),
                    })}
                    className="nd-btn !min-h-11"
                  >
                    {format.number(1, { signDisplay: "always" })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setExpanded(isExpanded ? null : m.id)}
                    aria-expanded={isExpanded}
                    aria-label={
                      isExpanded
                        ? t("hideDetails", { title: m.title })
                        : t("showDetails", { title: m.title })
                    }
                    className="nd-line dash-tool"
                  >
                    {isExpanded ? <ChevronUp /> : <ChevronDown />}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDuplicate(m.id)}
                    aria-label={t("duplicateLabel", { title: m.title })}
                    title={t("duplicate")}
                    className="nd-line dash-tool"
                    style={{ ["--line" as string]: "var(--c-purple)" }}
                  >
                    <Copy />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleDelete(m.id)}
                    aria-label={t("deleteLabel", { title: m.title })}
                    className="nd-line dash-tool"
                    style={{ ["--line" as string]: "var(--c-red)" }}
                  >
                    <Trash2 />
                  </button>
                </div>

                {isExpanded && (
                  <div className="col-span-full text-[17px]">
                    {m.description && (
                      <p className="mb-2 text-[var(--foreground)]">
                        {m.description}
                      </p>
                    )}
                    <p>
                      {t("created", {
                        date: format.dateTime(
                          new Date(m.created_at),
                          dateStyle
                        ),
                      })}
                    </p>
                    {status === "completed" && (
                      <p className="mt-1 text-[var(--success)]">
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
    </Widget>
  );
}
