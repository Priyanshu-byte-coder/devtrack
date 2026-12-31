"use client";

import { useEffect, useRef, useState } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import Widget from "@/components/dashboard/Widget";
import { readUserItem, TODAY_GOAL_PREFIX } from "@/components/user-storage";

const PROMPT_KEYS = [
  "building",
  "smallWin",
  "ship",
  "problem",
  "better",
] as const;

/** The longest goal /api/daily-focus accepts. */
const MAX_GOAL_LENGTH = 280;

function getDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function goalKey(userId: string, date: string): string {
  return `${TODAY_GOAL_PREFIX}${userId}:${date}`;
}

/** Keeps the local copy in step; an empty goal removes it. */
function cacheGoal(userId: string | undefined, date: string, goal: string) {
  if (!userId) return;
  try {
    if (goal) window.localStorage.setItem(goalKey(userId, date), goal);
    else window.localStorage.removeItem(goalKey(userId, date));
  } catch (e) {}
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
  const [today, setToday] = useState("");
  const userId = useSession().data?.githubId;
  const [isMounted, setIsMounted] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [error, setError] = useState<"save" | "clear" | null>(null);
  const hasLocalChange = useRef(false);

  useEffect(() => {
    let active = true;
    const now = new Date();
    const todayStr = getDateString(now);
    setToday(todayStr);
    setPromptIndex(getDailyPromptIndex(now));

    let localGoal = "";
    try {
      if (userId) {
        localGoal =
          readUserItem(
            goalKey(userId, todayStr),
            `${TODAY_GOAL_PREFIX}${todayStr}`
          )?.trim() ?? "";
      }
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
        const res = await fetch(`/api/daily-focus?date=${todayStr}`);
        if (res.ok) {
          const data = await res.json();
          // A delayed initial load must not undo an optimistic save or clear.
          if (active && !hasLocalChange.current && data.goal) {
            setGoal(data.goal);
            setInputValue(data.goal);
            setIsEditing(false);
            cacheGoal(userId, todayStr, data.goal);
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
  }, [userId]);

  /** Puts back the goal the server still has after a failed save or clear. */
  function restoreGoal(previousGoal: string) {
    setGoal(previousGoal);
    cacheGoal(userId, today, previousGoal);
  }

  async function handleSave() {
    const trimmedGoal = inputValue.trim();
    if (!trimmedGoal || !today) return;

    const previousGoal = goal;
    hasLocalChange.current = true;
    setIsSaving(true);
    setError(null);
    cacheGoal(userId, today, trimmedGoal);

    setGoal(trimmedGoal);
    setInputValue(trimmedGoal);
    setIsEditing(false);

    let saved = false;
    try {
      const res = await fetch("/api/daily-focus", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ goal_text: trimmedGoal, date: today }),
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
    if (!today) return;

    const previousGoal = goal;
    hasLocalChange.current = true;
    setIsClearing(true);
    setError(null);
    cacheGoal(userId, today, "");

    setGoal("");
    setInputValue("");
    setIsEditing(true);

    let cleared = false;
    try {
      const res = await fetch(`/api/daily-focus?date=${today}`, {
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

  return (
    <Widget
      title={t("todayFocus.title")}
      headingId="today-focus-title"
      tone="var(--c-green)"
    >
      {!isMounted ? (
        <div className="h-14 bg-[var(--control)]" />
      ) : goal && !isEditing ? (
        <>
          <p className="mb-5 break-words text-[clamp(24px,2.4vw,34px)] font-semibold leading-tight text-[var(--foreground)]">
            {goal}
          </p>
          <div className="nd-row">
            <button
              type="button"
              onClick={handleClear}
              disabled={isClearing || isSaving}
              className="nd-btn"
            >
              {isClearing ? t("todayFocus.clearing") : t("todayFocus.done")}
            </button>
            <button
              type="button"
              onClick={handleEdit}
              className="nd-btn nd-btn-alt"
            >
              {t("todayFocus.edit")}
            </button>
          </div>
        </>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void handleSave();
          }}
        >
          <label
            htmlFor="today-focus-input"
            className="mb-3 block text-xl text-[var(--foreground)]"
          >
            {prompt}
          </label>
          <div className="nd-field !w-full">
            <input
              id="today-focus-input"
              value={inputValue}
              onChange={(event) => setInputValue(event.target.value)}
              maxLength={MAX_GOAL_LENGTH}
              disabled={isSaving || isClearing}
              placeholder={t("todayFocus.placeholder")}
              aria-label={prompt}
            />
            <button
              type="submit"
              disabled={!inputValue.trim() || isSaving || isClearing}
              className="nd-btn"
            >
              {isSaving ? t("todayFocus.saving") : t("todayFocus.save")}
            </button>
          </div>
        </form>
      )}
      {error && (
        <p role="alert" className="mt-3 text-[var(--destructive)]">
          {error === "save"
            ? t("todayFocus.saveFailed")
            : t("todayFocus.clearFailed")}
        </p>
      )}
    </Widget>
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
  const [dayKey, setDayKey] = useState(() => getDateString());

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;

    function sync() {
      setDayKey(getDateString());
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
