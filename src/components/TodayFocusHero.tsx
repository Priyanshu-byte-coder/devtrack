"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Target } from "lucide-react";

const PROMPT_KEYS = [
  "building",
  "smallWin",
  "ship",
  "problem",
  "better",
] as const;

const STORAGE_PREFIX = "devtrack_today_goal_";
/** The longest goal /api/daily-focus accepts. */
const MAX_GOAL_LENGTH = 280;

function getTodayKey(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${STORAGE_PREFIX}${year}-${month}-${day}`;
}

function getDailyPromptIndex(date = new Date()): number {
  const dayIndex = Math.floor(date.getTime() / 86400000);
  return Math.abs(dayIndex) % PROMPT_KEYS.length;
}

/** Compact daily-focus card: one goal for today, saved locally and to the API. */
function TodayFocusCard() {
  const t = useTranslations("dashboard");
  const prompts = [
    t("todayFocus.prompts.building"),
    t("todayFocus.prompts.smallWin"),
    t("todayFocus.prompts.ship"),
    t("todayFocus.prompts.problem"),
    t("todayFocus.prompts.better"),
  ];
  const [goal, setGoal] = useState("");
  const [inputValue, setInputValue] = useState("");
  const [isEditing, setIsEditing] = useState(false);
  const [promptIndex, setPromptIndex] = useState(0);
  const prompt = prompts[promptIndex];
  const [todayKey, setTodayKey] = useState("");
  const [isMounted, setIsMounted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [error, setError] = useState<"save" | "clear" | null>(null);
  const hasLocalChange = useRef(false);

  useEffect(() => {
    let active = true;
    const now = new Date();
    const nextKey = getTodayKey(now);
    setTodayKey(nextKey);
    setPromptIndex(getDailyPromptIndex(now));

    let localGoal = "";
    try {
      localGoal = window.localStorage.getItem(nextKey)?.trim() ?? "";
      setGoal(localGoal);
      setInputValue(localGoal);
      setIsEditing(localGoal.length === 0);
    } catch (e) {
      setGoal("");
      setInputValue("");
      setIsEditing(true);
    }

    setIsMounted(true);

    async function fetchGoal() {
      try {
        const year = now.getFullYear();
        const month = String(now.getMonth() + 1).padStart(2, "0");
        const day = String(now.getDate()).padStart(2, "0");
        const todayStr = `${year}-${month}-${day}`;

        const res = await fetch(`/api/daily-focus?date=${todayStr}`);
        if (res.ok) {
          const data = await res.json();
          // A delayed initial load must not undo an optimistic save or clear.
          if (active && !hasLocalChange.current && data.goal) {
            setGoal(data.goal);
            setInputValue(data.goal);
            setIsEditing(false);
            try {
              window.localStorage.setItem(nextKey, data.goal);
            } catch (e) {}
          }
        }
      } catch (err) {
        console.error("Failed to fetch daily focus", err);
      }
    }

    fetchGoal();
    return () => {
      active = false;
    };
  }, []);

  /** Puts back the goal the server still has after a failed save or clear. */
  function restoreGoal(previousGoal: string) {
    setGoal(previousGoal);
    try {
      if (previousGoal) window.localStorage.setItem(todayKey, previousGoal);
      else window.localStorage.removeItem(todayKey);
    } catch (e) {}
  }

  async function handleSave() {
    const trimmedGoal = inputValue.trim();
    if (!trimmedGoal || !todayKey) return;

    const previousGoal = goal;
    hasLocalChange.current = true;
    setIsSaving(true);
    setError(null);
    try {
      window.localStorage.setItem(todayKey, trimmedGoal);
    } catch (e) {}

    setGoal(trimmedGoal);
    setInputValue(trimmedGoal);
    setIsEditing(false);

    let saved = false;
    try {
      const todayStr = todayKey.replace(STORAGE_PREFIX, "");
      const res = await fetch("/api/daily-focus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal_text: trimmedGoal, date: todayStr }),
      });
      saved = res.ok;
    } catch (err) {
      console.error("Failed to save daily focus", err);
    } finally {
      setIsSaving(false);
    }

    // The server still has the old goal, and the next load would show it
    // again, so keep the form open with the text for another try.
    if (!saved) {
      restoreGoal(previousGoal);
      setIsEditing(true);
      setError("save");
    }
  }

  async function handleClear() {
    if (!todayKey) return;

    const previousGoal = goal;
    hasLocalChange.current = true;
    setIsClearing(true);
    setError(null);
    try {
      window.localStorage.removeItem(todayKey);
    } catch (e) {}

    setGoal("");
    setInputValue("");
    setIsEditing(true);

    let cleared = false;
    try {
      const todayStr = todayKey.replace(STORAGE_PREFIX, "");
      const res = await fetch(`/api/daily-focus?date=${todayStr}`, {
        method: "DELETE",
      });
      cleared = res.ok;
    } catch (err) {
      console.error("Failed to clear daily focus", err);
    } finally {
      setIsClearing(false);
    }

    if (!cleared) {
      restoreGoal(previousGoal);
      setInputValue(previousGoal);
      setIsEditing(false);
      setError("clear");
    }
  }

  function handleEdit() {
    setInputValue(goal);
    setIsEditing(true);
  }

  const inputClass =
    "min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-3 py-2 text-sm text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] disabled:opacity-50";
  const smallButton =
    "rounded-lg px-3 py-2 text-sm font-medium transition disabled:cursor-not-allowed disabled:opacity-50";

  return (
    <section
      aria-labelledby="today-focus-title"
      className="px-frame bg-[var(--card)] p-4"
    >
      <div className="mb-3 flex items-center gap-2">
        <Target className="h-4 w-4 text-[var(--accent)]" aria-hidden="true" />
        <h2
          id="today-focus-title"
          className="font-pixel text-xs uppercase tracking-[0.12em] text-[var(--card-foreground)]"
        >
          {t("todayFocus.title")}
        </h2>
      </div>

      {!isMounted ? (
        <div className="h-9 rounded-lg skeleton-shimmer" />
      ) : goal && !isEditing ? (
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 text-sm font-medium text-[var(--card-foreground)]">
            {goal}
          </p>
          <button
            type="button"
            onClick={handleEdit}
            className={`${smallButton} secondary-button`}
          >
            {t("todayFocus.edit")}
          </button>
          <button
            type="button"
            onClick={handleClear}
            disabled={isClearing || isSaving}
            className={`${smallButton} text-[var(--muted-foreground)] hover:text-[var(--destructive)]`}
          >
            {isClearing ? t("todayFocus.clearing") : t("todayFocus.done")}
          </button>
        </div>
      ) : (
        <form
          className="space-y-2.5"
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
        >
          <label
            htmlFor="today-focus-input"
            className="block text-xs font-normal text-[var(--muted-foreground)] leading-relaxed"
          >
            {prompt}
          </label>
          <div className="flex gap-2">
            <input
              id="today-focus-input"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              maxLength={MAX_GOAL_LENGTH}
              disabled={isSaving || isClearing}
              placeholder={t("todayFocus.placeholder")}
              aria-label={prompt}
              className={inputClass}
            />
            <button
              type="submit"
              disabled={!inputValue.trim() || isSaving || isClearing}
              className={`${smallButton} primary-button`}
            >
              {isSaving ? t("todayFocus.saving") : t("todayFocus.save")}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-2 text-xs text-[var(--destructive)]">
          {error === "save"
            ? t("todayFocus.saveFailed")
            : t("todayFocus.clearFailed")}
        </p>
      )}
    </section>
  );
}

/**
 * The card works out today's date once, when it mounts. A dashboard left open
 * past midnight would keep showing yesterday's goal and save new ones under
 * yesterday's date, so this starts the card afresh when the local date
 * changes. Timers are throttled in background tabs, so the date is also
 * checked when the tab becomes visible again.
 */
export default function TodayFocusHero() {
  const [dayKey, setDayKey] = useState(() => getTodayKey());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    function sync() {
      setDayKey(getTodayKey());
      clearTimeout(timer);
      const now = new Date();
      const nextMidnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1
      );
      // A moment past midnight, so the clock has certainly crossed it.
      timer = setTimeout(sync, nextMidnight.getTime() - now.getTime() + 1000);
    }

    function onVisible() {
      if (document.visibilityState === "visible") sync();
    }

    sync();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return <TodayFocusCard key={dayKey} />;
}
