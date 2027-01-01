"use client";

import { registerDashboardRefresh } from "@/lib/dashboard-sync";
import { parseGitHubRateLimit } from "@/lib/github-rate-limit-client";
import {
  useCallback,
  useEffect,
  useState,
  useRef,
  type CSSProperties,
} from "react";
import { RefreshCw, Search, Trash2, X, Zap } from "lucide-react";
import { useSession } from "next-auth/react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { useDashboardWidgetA11y } from "@/components/dashboard/DashboardWidgetA11yContext";
import {
  filterGoals,
  formatGoalWeek,
  formatGoalUnit,
  shouldShowGoalFilters,
  submitGoalWithRefresh,
  type GoalStatusFilter,
} from "@/lib/goal-tracker";
import ConfirmModal from "@/components/ConfirmModal";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";
import { buildPublicGoalShareUrl } from "@/lib/goals/share";
import { daysBetween, toLocalDateStr } from "@/lib/date-utils";
import GoalHistory from "@/components/GoalHistory";
import { serverMessage } from "@/i18n/server-message";
import WidgetSkeleton from "./WidgetSkeleton";
import Widget from "@/components/dashboard/Widget";
import { goalScene, goalTone } from "@/components/dashboard/goals/goalScene";
import { Field, Toggle } from "@/components/settings/SettingsParts";
import "@/components/settings/settings.css";
import "@/components/dashboard/parts.css";
import "@/components/dashboard/goals/goals.css";

type Recurrence = "none" | "weekly" | "monthly";
type GoalCategory = "side-project" | "work" | "dsa" | "open-source";

interface Goal {
  id: string;
  title: string;
  target: number;
  current: number;
  unit: string;
  recurrence: Recurrence;
  deadline: string | null;
  is_public: boolean;
  period_start: string;
  last_synced_at: string | null;
  week_start: string | null;
  category?: GoalCategory | null;
  last_period: {
    period_start: string;
    period_end: string;
    target: number;
    achieved: number;
    completed: boolean;
  } | null;
}

const CATEGORY_COLORS: Record<GoalCategory, string> = {
  "side-project": "#d9a6ff",
  work: "var(--c-cyan)",
  dsa: "var(--c-gold)",
  "open-source": "var(--c-green)",
};

const CATEGORY_OPTIONS: GoalCategory[] = [
  "side-project",
  "work",
  "dsa",
  "open-source",
];

const STATUS_FILTER_VALUES: GoalStatusFilter[] = ["all", "active", "completed"];

function getDeadlineDaysLeft(deadline: string): number {
  // The UTC timestamp encodes the date selected in the user's local picker.
  return daysBetween(toLocalDateStr(), deadline.slice(0, 10));
}

export function useGoalTracker() {
  const t = useTranslations("goals");
  const locale = useLocale();
  const [goals, setGoals] = useState<Goal[]>([]);
  const pendingIncrements = useRef(new Set<string>());
  const [incrementingIds, setIncrementingIds] = useState<ReadonlySet<string>>(
    () => new Set()
  );
  const [incrementError, setIncrementError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  // Empty list is only trustworthy after /api/goals succeeds. A failed load
  // leaves goals as [] too, which must not look like "you have no goals".
  const [goalsLoaded, setGoalsLoaded] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<Date | null>(null);
  const [title, setTitle] = useState("");
  const [target, setTarget] = useState(7);
  const [unit, setUnit] = useState("commits");
  const [recurrence, setRecurrence] = useState<Recurrence>("none");
  const [deadline, setDeadline] = useState("");
  const [category, setCategory] = useState<GoalCategory | "">("");
  const [activeCategoryFilter, setActiveCategoryFilter] =
    useState<GoalCategory | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<GoalStatusFilter>("all");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [activeConfettiGoalId, setActiveConfettiGoalId] = useState<
    string | null
  >(null);
  const prevGoalsRef = useRef<Map<string, boolean>>(new Map());
  const initialLoadDoneRef = useRef<boolean>(false);

  const latestGoals = useRef<Promise<Goal[]> | null>(null);
  const loadGoals = useCallback(() => {
    const read = async () => {
      const response = await fetch("/api/goals");
      if (!response.ok) {
        throw new Error(`Failed to load goals (HTTP ${response.status})`);
      }
      const data: { goals: Goal[] } = await response.json();
      return data.goals ?? [];
    };

    const request: Promise<Goal[]> = read()
      .then(
        (goals) => {
          if (latestGoals.current && latestGoals.current !== request)
            return latestGoals.current;
          setGoals(goals);
          setGoalsLoaded(true);
          setLastUpdated(new Date());
          return goals;
        },
        (error) => {
          if (latestGoals.current && latestGoals.current !== request)
            return latestGoals.current;
          // A failed reload means the current list is no longer confirmed,
          // even if an earlier load succeeded with no goals.
          setGoalsLoaded(false);
          throw error;
        }
      )
      .finally(() => {
        if (latestGoals.current === request) setLoading(false);
      });
    latestGoals.current = request;
    return request;
  }, []);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    setSyncError(null);
    try {
      const res = await fetch("/api/goals/sync", { method: "POST" });
      if (!res.ok) {
        // Read the body exactly once — the Fetch API body stream can only be
        // consumed once, so we must store the result before branching on status.
        let errData: { error?: string } = {};
        try {
          errData = await res.json();
        } catch (_) {}

        if (res.status === 429) {
          // GitHub's limit comes with a code, not a message to show.
          const message = parseGitHubRateLimit(errData) ? null : errData.error;
          setSyncError(serverMessage(locale, message, t("errors.rateLimit")));
        } else if (res.status === 401) {
          setSyncError(t("errors.unauthorized"));
        } else if (res.status === 502) {
          setSyncError(t("errors.badGateway"));
        } else {
          setSyncError(
            serverMessage(locale, errData.error, t("errors.syncFailed"))
          );
        }
        return;
      }
      await loadGoals();
    } catch (e) {
      setSyncError(t("errors.syncNetwork"));
    } finally {
      setSyncing(false);
    }
  }, [loadGoals, locale, t]);

  useEffect(() => {
    const initial = loadGoals();
    initial
      .then(async (fetchedGoals) => {
        if (initial !== latestGoals.current) return;
        const needsSync = fetchedGoals.some((g: Goal) => {
          // auto-sync applies to all goal types
          if (!g.last_synced_at) return true;
          const syncedAt = new Date(g.last_synced_at).getTime();
          return Date.now() - syncedAt > 15 * 60 * 1000;
        });
        if (needsSync) {
          await handleSync();
        }
      })
      .catch(() => {
        if (initial === latestGoals.current)
          setSyncError(t("errors.loadFailed"));
      });
  }, [loadGoals, handleSync, t]);

  useEffect(() => {
    return registerDashboardRefresh(async () => {
      setSyncError(null);
      try {
        await loadGoals();
      } catch (error) {
        setSyncError(t("errors.syncFailed"));
        throw error;
      }
    });
  }, [loadGoals, t]);

  async function handleCreate(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setCreating(true);
    setCreateError(null);

    if (target <= 0) {
      setCreateError(t("errors.targetPositive"));
      setCreating(false);
      return;
    }

    try {
      const result = await submitGoalWithRefresh({
        payload: {
          title,
          target,
          unit,
          recurrence,
          deadline: deadline || null,
          category: category || null,
        },
        handleSync,
        loadGoals,
        locale,
        messages: {
          createFailed: t("errors.createFailed"),
          refreshFailed: t("errors.refreshFailed"),
        },
      });

      if (!result.created) {
        setCreateError(result.error);
        return;
      }

      setTitle("");
      setTarget(7);
      setUnit("commits");
      setRecurrence("none");
      setDeadline("");
      setCategory("");

      if (result.error) {
        setSyncError(result.error);
      }
    } catch (e) {
      setCreateError(t("errors.createFailed"));
    } finally {
      setCreating(false);
    }
  }

  async function handleIncrement(goal: Goal) {
    const pending = pendingIncrements.current;
    if (goal.current >= goal.target || pending.has(goal.id)) return;
    pending.add(goal.id);
    setIncrementingIds(new Set(pending));
    setIncrementError(null);

    try {
      const res = await fetch(`/api/goals/${goal.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ current: goal.current + 1 }),
      });
      if (!res.ok) {
        setIncrementError(t("errors.incrementFailed"));
        return;
      }
      const data: { goal?: { current?: number } } = await res.json();
      const current = data.goal?.current;
      if (typeof current !== "number" || !Number.isFinite(current)) {
        setIncrementError(t("errors.incrementFailed"));
        return;
      }
      setGoals((previous) =>
        previous.map((item) =>
          item.id === goal.id ? { ...item, current } : item
        )
      );
    } catch {
      setIncrementError(t("errors.incrementFailed"));
    } finally {
      pending.delete(goal.id);
      setIncrementingIds(new Set(pending));
    }
  }

  async function handleDelete(id: string) {
    const previousGoals = goals;
    setGoals((prev) => prev.filter((g) => g.id !== id));
    setConfirmingId(null);
    setDeletingId(id);
    setDeleteError(null);

    try {
      const res = await fetch(`/api/goals/${id}`, { method: "DELETE" });
      if (!res.ok) {
        setGoals(previousGoals);
        setDeleteError(t("errors.deleteFailed"));
      }
    } catch (e) {
      setGoals(previousGoals);
      setDeleteError(t("errors.deleteNetwork"));
    } finally {
      setDeletingId(null);
    }
  }

  function getCompletionLabel(goal: Goal): string {
    if (goal.current >= goal.target) {
      if (goal.current > goal.target) return t("status.surpassed");
      if (goal.recurrence === "weekly") return t("status.completedWeekly");
      if (goal.recurrence === "monthly") return t("status.completedMonthly");
      return t("status.completed");
    }

    if (goal.deadline) {
      const daysLeft = getDeadlineDaysLeft(goal.deadline);
      if (daysLeft < 0) return t("status.overdue");
      if (daysLeft === 0) return t("status.dueToday");
      return t("status.daysLeft", { count: daysLeft });
    }

    return "";
  }

  useEffect(() => {
    if (goals.length === 0) return;

    if (!initialLoadDoneRef.current) {
      const map = new Map<string, boolean>();
      for (const g of goals) {
        map.set(g.id, g.current >= g.target);
      }
      prevGoalsRef.current = map;
      initialLoadDoneRef.current = true;
      return;
    }

    for (const g of goals) {
      const isCompleted = g.current >= g.target;
      const wasCompleted = prevGoalsRef.current.get(g.id);

      if (wasCompleted === false && isCompleted) {
        if (
          typeof window !== "undefined" &&
          typeof window.matchMedia === "function" &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ) {
          setActiveConfettiGoalId(g.id);
          setTimeout(() => {
            setActiveConfettiGoalId((curr) => (curr === g.id ? null : curr));
          }, 2500);
        }
      }

      prevGoalsRef.current.set(g.id, isCompleted);
    }
  }, [goals]);

  return {
    goals,
    setGoals,
    loading,
    goalsLoaded,
    setLoading,
    syncing,
    syncError,
    setSyncError,
    lastUpdated,
    title,
    setTitle,
    target,
    setTarget,
    unit,
    setUnit,
    recurrence,
    setRecurrence,
    deadline,
    setDeadline,
    category,
    setCategory,
    activeCategoryFilter,
    setActiveCategoryFilter,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    creating,
    createError,
    confirmingId,
    setConfirmingId,
    deletingId,
    deleteError,
    setDeleteError,
    activeConfettiGoalId,
    handleSync,
    handleCreate,
    handleDelete,
    handleIncrement,
    incrementingIds,
    incrementError,
    getCompletionLabel,
  };
}

export default function GoalTracker() {
  const t = useTranslations("goals");
  const format = useFormatter();
  const locale = useLocale();
  const {
    goals,
    setGoals,
    loading,
    goalsLoaded,
    syncing,
    syncError,
    setSyncError,
    lastUpdated,
    title,
    setTitle,
    target,
    setTarget,
    unit,
    setUnit,
    recurrence,
    setRecurrence,
    deadline,
    setDeadline,
    category,
    setCategory,
    activeCategoryFilter,
    setActiveCategoryFilter,
    searchQuery,
    setSearchQuery,
    statusFilter,
    setStatusFilter,
    creating,
    createError,
    confirmingId,
    setConfirmingId,
    deletingId,
    deleteError,
    setDeleteError,
    activeConfettiGoalId,
    handleSync,
    handleCreate,
    handleDelete,
    handleIncrement,
    incrementingIds,
    incrementError,
    getCompletionLabel,
  } = useGoalTracker();
  const updatedLabel = useMinutesAgo(lastUpdated);

  const { setSummary, setIsUpdating } = useDashboardWidgetA11y("goal-tracker");

  useEffect(() => {
    setIsUpdating(loading);
  }, [loading, setIsUpdating]);

  useEffect(() => {
    const activeCount = goals.filter(
      (goal) => goal.current < goal.target
    ).length;
    const completedCount = goals.filter(
      (goal) => goal.current >= goal.target
    ).length;
    setSummary(
      t("summary", { active: activeCount, completed: completedCount })
    );
  }, [goals, setSummary, t]);

  // The launch site above shows the same list.
  goalScene.useShare(goalsLoaded ? goals : null, loading);

  const filterVisibility = shouldShowGoalFilters(goals);
  const showCategoryFilter = goals.some((goal) => goal.category);

  // Reset hidden controls so the list is never filtered by something the user
  // can no longer see.
  useEffect(() => {
    if (!showCategoryFilter) setActiveCategoryFilter(null);
    if (!filterVisibility.search) setSearchQuery("");
    if (!filterVisibility.status) setStatusFilter("all");
  }, [
    showCategoryFilter,
    filterVisibility.search,
    filterVisibility.status,
    setActiveCategoryFilter,
    setSearchQuery,
    setStatusFilter,
  ]);

  const visibleGoals = filterGoals(goals, {
    query: filterVisibility.search ? searchQuery : "",
    status: filterVisibility.status ? statusFilter : "all",
    category: showCategoryFilter ? activeCategoryFilter : null,
  });

  const { data: session } = useSession();

  const githubLogin =
    typeof (session as { githubLogin?: unknown } | null)?.githubLogin ===
    "string"
      ? (session as { githubLogin: string }).githubLogin
      : null;

  const { copy: copyText, isCopied } = useCopyToClipboard();
  const [sharingGoalId, setSharingGoalId] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  // The bars start at 0% and fill right after the first render with goals.
  const [barsAnimated, setBarsAnimated] = useState(false);
  useEffect(() => {
    if (goals.length > 0 && !barsAnimated) {
      setBarsAnimated(true);
    }
  }, [goals, barsAnimated]);

  const toggleGoalSharing = async (goalId: string, nextValue: boolean) => {
    setSharingGoalId(goalId);
    setShareError(null);

    try {
      const response = await fetch(`/api/goals/${goalId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ is_public: nextValue }),
      });

      if (!response.ok) {
        setShareError(t("errors.shareUpdateFailed"));
        return;
      }

      const data: { goal: Goal } = await response.json();

      setGoals((currentGoals) =>
        currentGoals.map((goal) =>
          goal.id === data.goal.id ? data.goal : goal
        )
      );
    } catch {
      setShareError(t("errors.shareUpdateNetwork"));
    } finally {
      setSharingGoalId(null);
    }
  };

  const copyGoalShareLink = async (goalId: string) => {
    if (!githubLogin) {
      setShareError(t("errors.shareBuildFailed"));
      return;
    }

    const shareUrl = buildPublicGoalShareUrl(
      window.location.origin,
      githubLogin,
      goalId
    );

    if (!(await copyText(shareUrl, goalId))) {
      setShareError(t("errors.shareCopyFailed"));
    }
  };

  const activeConfirmingGoal = goals.find((g) => g.id === confirmingId);

  if (loading) {
    return (
      <WidgetSkeleton title={t("skeletonTitle")}>
        <div aria-hidden="true" className="grid gap-9 pt-4">
          <div className="dash-wait h-24" />
          <div className="dash-wait h-24" />
          <div className="dash-wait h-24" />
        </div>
      </WidgetSkeleton>
    );
  }

  const alert = (message: string | null, onDismiss: () => void) =>
    message && (
      <div className="dash-alert">
        <p>{message}</p>
        <button
          type="button"
          onClick={onDismiss}
          className="dash-close"
          aria-label={t("dismissError")}
        >
          <X aria-hidden="true" />
        </button>
      </div>
    );

  return (
    <Widget
      title={t("title")}
      controls={
        <button
          type="button"
          onClick={handleSync}
          disabled={syncing}
          title={t("refreshLabel")}
          aria-label={t("refreshLabel")}
          className="nd-line nd-chip"
        >
          <RefreshCw
            className={`h-5 w-5 ${syncing ? "motion-safe:animate-spin" : ""}`}
            aria-hidden="true"
          />
          {syncing ? t("refreshingButton") : t("refreshButton")}
        </button>
      }
    >
      {alert(syncError, () => setSyncError(null))}
      {incrementError && (
        <p role="alert" className="dash-alert">
          {incrementError}
        </p>
      )}
      {alert(deleteError, () => setDeleteError(null))}
      {alert(shareError, () => setShareError(null))}

      {goals.length === 0 ? (
        // Show the empty hint only after a successful load, and never while
        // an error banner is on screen. Refresh stays available either way.
        goalsLoaded &&
        !syncError && (
          <p className="max-w-[34ch] py-4 text-[clamp(22px,2.2vw,30px)] font-semibold leading-snug text-[var(--foreground)]">
            {t("empty")}
          </p>
        )
      ) : (
        <>
          {(filterVisibility.search ||
            filterVisibility.status ||
            showCategoryFilter) && (
            <div className="mb-4 flex flex-wrap items-center gap-x-8 gap-y-4">
              {filterVisibility.search && (
                <div className="nd-field dash-search">
                  <Search aria-hidden="true" />
                  <input
                    type="search"
                    name="search"
                    autoComplete="off"
                    spellCheck={false}
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t("filters.searchPlaceholder")}
                    aria-label={t("filters.searchAriaLabel")}
                    className="[&::-webkit-search-cancel-button]:appearance-none"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery("")}
                      aria-label={t("filters.clearSearchAriaLabel")}
                      className="dash-close"
                    >
                      <X aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
              {filterVisibility.status && (
                <div
                  role="group"
                  aria-label={t("filters.statusAriaLabel")}
                  className="dash-choice"
                >
                  {STATUS_FILTER_VALUES.map((value) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setStatusFilter(value)}
                      aria-pressed={statusFilter === value}
                      className="nd-line nd-chip"
                      style={{ ["--line" as string]: "var(--c-gold)" }}
                    >
                      {t(`filters.statuses.${value}`)}
                    </button>
                  ))}
                </div>
              )}
              {showCategoryFilter && (
                <div
                  role="group"
                  aria-label={t("filters.categoryAriaLabel")}
                  className="dash-choice"
                >
                  <button
                    type="button"
                    onClick={() => setActiveCategoryFilter(null)}
                    aria-pressed={activeCategoryFilter === null}
                    className="nd-line nd-chip"
                  >
                    {t("filters.statuses.all")}
                  </button>
                  {CATEGORY_OPTIONS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      onClick={() =>
                        setActiveCategoryFilter((curr) =>
                          curr === c ? null : c
                        )
                      }
                      aria-pressed={activeCategoryFilter === c}
                      className="nd-line nd-chip"
                      style={{ ["--line" as string]: CATEGORY_COLORS[c] }}
                    >
                      {t(`categories.${c}`)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          {visibleGoals.length === 0 && (
            <p role="status" className="py-6 text-xl">
              {t("noMatches")}
            </p>
          )}

          <ul className="dash-items">
            {visibleGoals.map((goal) => {
              const progressWidth = Math.max(
                0,
                Math.min((goal.current / Math.max(goal.target, 1)) * 100, 100)
              );
              const completed = goal.current >= goal.target;
              const completionLabel = getCompletionLabel(goal);
              const isOverdue =
                !completed &&
                !!goal.deadline &&
                getDeadlineDaysLeft(goal.deadline) < 0;
              const isAutoSynced =
                goal.unit === "commits" || goal.unit === "prs";
              const unitLabel = formatGoalUnit(
                goal.unit,
                goal.target,
                (unitKey, count) => t(`units.${unitKey}`, { count })
              );
              const lastPeriodUnitLabel = goal.last_period
                ? formatGoalUnit(
                    goal.unit,
                    goal.last_period.target,
                    (unitKey, count) => t(`units.${unitKey}`, { count })
                  )
                : goal.unit;

              return (
                <li
                  key={goal.id}
                  className="goal-row"
                  data-done={completed || undefined}
                  style={{
                    ["--tone" as string]: goalTone(goals.indexOf(goal)),
                  }}
                  tabIndex={0}
                  aria-label={t("goalAriaLabel", {
                    title: goal.title,
                    current: goal.current,
                    target: goal.target,
                    unit: unitLabel,
                    status: completionLabel || t("status.inProgress"),
                  })}
                  onKeyDown={(e) => {
                    // Keys pressed on a button in the row belong to it.
                    if (e.target !== e.currentTarget) return;
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      e.currentTarget
                        .querySelector<HTMLButtonElement>(
                          "button:not([disabled])"
                        )
                        ?.click();
                    }
                  }}
                >
                  {activeConfettiGoalId === goal.id && <ConfettiBurst />}
                  <div className="min-w-0">
                    <p className="dash-name">{goal.title}</p>
                    <div className="dash-tags">
                      {completed && (
                        <b data-good="">{t("status.questComplete")}</b>
                      )}
                      {completionLabel && (
                        <span
                          data-good={completed || undefined}
                          data-bad={isOverdue || undefined}
                          data-warn={(!completed && !isOverdue) || undefined}
                        >
                          {completionLabel}
                        </span>
                      )}
                      {goal.category && (
                        <span
                          className="dash-ink"
                          style={{
                            ["--ink" as string]: CATEGORY_COLORS[goal.category],
                          }}
                        >
                          {t(`categories.${goal.category}`)}
                        </span>
                      )}
                      {goal.recurrence !== "none" && (
                        <span>{t(`recurrence.${goal.recurrence}`)}</span>
                      )}
                      {isAutoSynced && (
                        <span
                          className="inline-flex items-center gap-1.5"
                          title={
                            goal.last_synced_at
                              ? t("badges.lastSynced", {
                                  time: format.dateTime(
                                    new Date(goal.last_synced_at),
                                    { hour: "numeric", minute: "2-digit" }
                                  ),
                                })
                              : t("badges.autoSyncedTooltip")
                          }
                        >
                          <Zap className="h-4 w-4" aria-hidden="true" />
                          {t("badges.autoSynced")}
                        </span>
                      )}
                      {goal.recurrence === "weekly" && goal.week_start && (
                        <span>
                          {formatGoalWeek(goal.week_start, locale, (range) =>
                            t("weekRange", range)
                          )}
                        </span>
                      )}
                      {goal.last_period && (
                        <span
                          data-good={goal.last_period.completed || undefined}
                          title={t("lastPeriodTitle", {
                            date: format.dateTime(
                              new Date(goal.last_period.period_end),
                              {
                                month: "short",
                                day: "numeric",
                                year: "numeric",
                              }
                            ),
                          })}
                        >
                          {t("lastPeriod", {
                            icon: goal.last_period.completed ? "✓" : "○",
                            achieved: goal.last_period.achieved,
                            target: goal.last_period.target,
                            unit: lastPeriodUnitLabel,
                          })}
                        </span>
                      )}
                    </div>
                  </div>

                  <p className="dash-count">
                    {goal.current}/{goal.target} {unitLabel}
                  </p>

                  <div className="dash-meter">
                    <div
                      style={{ width: `${barsAnimated ? progressWidth : 0}%` }}
                      role="progressbar"
                      aria-valuenow={goal.current}
                      aria-valuemin={0}
                      aria-valuemax={goal.target}
                      aria-label={t("progressAriaLabel", {
                        current: goal.current,
                        target: goal.target,
                        unit: unitLabel,
                      })}
                    />
                  </div>

                  <div className="nd-row">
                    {!isAutoSynced && (
                      <button
                        type="button"
                        onClick={() => void handleIncrement(goal)}
                        disabled={completed || incrementingIds.has(goal.id)}
                        aria-busy={incrementingIds.has(goal.id)}
                        aria-label={t("incrementAriaLabel", {
                          title: goal.title,
                        })}
                        className="nd-btn !min-h-11"
                      >
                        +1
                      </button>
                    )}
                    <Toggle
                      name="is_public"
                      checked={Boolean(goal.is_public)}
                      disabled={sharingGoalId === goal.id}
                      onChange={(event) =>
                        toggleGoalSharing(goal.id, event.currentTarget.checked)
                      }
                      aria-label={t("share.publicAriaLabel", {
                        title: goal.title,
                      })}
                    >
                      {t("share.publicLabel")}
                    </Toggle>
                    {goal.is_public && (
                      <button
                        type="button"
                        onClick={() => copyGoalShareLink(goal.id)}
                        className="goal-link nd-line nd-chip !min-h-11"
                      >
                        <CopyFeedback
                          copied={isCopied(goal.id)}
                          label={t("share.copyLink")}
                          copiedLabel={t("share.copied")}
                          copiedClassName=""
                        />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setConfirmingId(goal.id)}
                      disabled={deletingId === goal.id}
                      className="nd-line dash-tool"
                      style={{ ["--line" as string]: "var(--c-red)" }}
                      aria-label={t("deleteAriaLabel", { title: goal.title })}
                      title={t("deleteTitle")}
                    >
                      <Trash2 aria-hidden="true" />
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      )}

      {updatedLabel && <p className="nd-note mt-4">{updatedLabel}</p>}

      <form
        id="create-goal-form"
        onSubmit={handleCreate}
        className="nd-panel dash-form mt-10 scroll-mt-24"
        style={{ ["--line" as string]: "var(--c-red)" }}
      >
        <Field
          label={t("form.titleLabel")}
          htmlFor="goal-title"
          className="wide"
        >
          <input
            id="goal-title"
            name="title"
            type="text"
            autoComplete="off"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={100}
            placeholder={t("form.titlePlaceholder")}
            required
            disabled={creating}
            aria-label={t("form.titleLabel")}
          />
        </Field>
        <Field label={t("form.targetLabel")} htmlFor="goal-target">
          <input
            id="goal-target"
            name="target"
            type="number"
            inputMode="numeric"
            autoComplete="off"
            min={1}
            max={10000}
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
            disabled={creating}
            aria-label={t("form.targetLabel")}
          />
        </Field>
        <Field label={t("form.unitLabel")} htmlFor="goal-unit">
          <select
            id="goal-unit"
            name="unit"
            aria-label={t("form.unitLabel")}
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            disabled={creating}
          >
            <option value="commits">{t("form.unitOptions.commits")}</option>
            <option value="prs">{t("form.unitOptions.prs")}</option>
            <option value="hours">{t("form.unitOptions.hours")}</option>
            <option value="streak">{t("form.unitOptions.streak")}</option>
            <option value="language">{t("form.unitOptions.language")}</option>
          </select>
        </Field>
        <Field label={t("form.categoryLabel")} htmlFor="goal-category">
          <select
            id="goal-category"
            name="category"
            aria-label={t("form.categoryLabel")}
            value={category}
            onChange={(e) => setCategory(e.target.value as GoalCategory | "")}
            disabled={creating}
          >
            <option value="">{t("form.noCategory")}</option>
            {CATEGORY_OPTIONS.map((c) => (
              <option key={c} value={c}>
                {t(`categories.${c}`)}
              </option>
            ))}
          </select>
        </Field>
        {recurrence === "none" && (
          <Field label={t("form.deadlineLabel")} htmlFor="goal-deadline">
            <input
              id="goal-deadline"
              name="deadline"
              type="date"
              autoComplete="off"
              value={deadline}
              onChange={(e) => setDeadline(e.target.value)}
              disabled={creating}
              min={toLocalDateStr()}
              aria-label={t("form.deadlineLabel")}
            />
          </Field>
        )}

        <div
          role="group"
          aria-labelledby="recurrence-label"
          className="wide set-field"
        >
          <span
            id="recurrence-label"
            className="mb-2 block text-[17px] font-semibold text-[var(--foreground)]"
          >
            {t("form.recurrenceLabel")}
          </span>
          <div className="dash-choice">
            {(["none", "weekly", "monthly"] as Recurrence[]).map((r) => (
              <button
                key={r}
                type="button"
                onClick={() => setRecurrence(r)}
                disabled={creating}
                aria-pressed={recurrence === r}
                className="nd-line nd-chip"
                style={{ ["--line" as string]: "var(--c-gold)" }}
              >
                {t(`recurrence.${r}`)}
              </button>
            ))}
          </div>
          {recurrence !== "none" && (
            <p className="nd-note mt-3">
              {recurrence === "weekly"
                ? t("recurrence.weeklyHint")
                : t("recurrence.monthlyHint")}
            </p>
          )}
        </div>

        {(unit === "commits" || unit === "prs") && (
          <p className="nd-note wide">{t("form.autoSyncHint")}</p>
        )}
        {createError && (
          <p className="wide text-[var(--destructive)]">{createError}</p>
        )}
        <button
          type="submit"
          disabled={creating || !title.trim()}
          className="nd-btn wide justify-self-start"
        >
          {creating ? t("form.submitting") : t("form.submit")}
        </button>
      </form>

      <ConfirmModal
        isOpen={confirmingId !== null}
        title={t("deleteModal.title")}
        message={t("deleteModal.message", {
          title: activeConfirmingGoal?.title || t("deleteModal.fallbackTitle"),
        })}
        confirmLabel={
          deletingId ? t("deleteModal.deleting") : t("deleteModal.confirm")
        }
        cancelLabel={t("deleteModal.cancel")}
        confirmVariant="destructive"
        onConfirm={() => {
          if (confirmingId) handleDelete(confirmingId);
        }}
        onCancel={() => setConfirmingId(null)}
      />

      <GoalHistory />
    </Widget>
  );
}

/** Blocks that fly out of a goal the moment it's done. */
function ConfettiBurst() {
  const [blocks] = useState(() =>
    Array.from({ length: 35 }, (_, i) => {
      const angle = Math.random() * Math.PI * 2;
      const distance = 60 + Math.random() * 220;
      return {
        background: goalTone(i),
        "--tx": `${Math.cos(angle) * distance}px`,
        "--ty": `${Math.sin(angle) * distance - 30}px`,
        "--rot": `${Math.random() * 360 + 180}deg`,
      } as CSSProperties;
    })
  );

  return (
    <div className="goal-burst" aria-hidden="true">
      {blocks.map((style, i) => (
        <i key={i} style={style} />
      ))}
    </div>
  );
}
