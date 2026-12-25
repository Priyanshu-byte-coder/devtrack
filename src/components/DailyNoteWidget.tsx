"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";

/**
 * The user's local date as YYYY-MM-DD, built from the browser's local
 * calendar fields. `toISOString()` would give the UTC date instead, which
 * is the bug in #4715: east of UTC the widget showed yesterday's plan as
 * today's and edits overwrote yesterday's note. Same helper shape as
 * TodayFocusHero's `getTodayKey`, without the storage prefix.
 */
function getLocalDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function DailyNoteWidget() {
  const t = useTranslations("goals.dailyNote");
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false);
  const [staleDate, setStaleDate] = useState(false);
  const [note, setNote] = useState("");
  const [yesterdayNote, setYesterdayNote] = useState("");
  const [showYesterday, setShowYesterday] = useState(false);
  const loadedDate = useRef<string | null>(null);
  const switchingDate = useRef(false);
  const loadingNotes = useRef(false);
  const editRevision = useRef(0);
  const saveQueue = useRef<Promise<void>>(Promise.resolve());
  const pendingEdit = useRef<{ note: string; date: string } | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );

  const fetchNotes = useCallback(async () => {
    if (loadingNotes.current) return;
    loadingNotes.current = true;
    try {
      setLoading(true);
      setLoadFailed(false);

      // The request may span midnight (or a local timezone change). Never
      // expose a response as today's plan unless it is for the current day.
      for (;;) {
        const date = getLocalDateString();
        const response = await fetch(`/api/daily-note?date=${date}`);
        if (!response.ok) throw new Error("Failed to fetch notes");

        const data = await response.json();
        if (date !== getLocalDateString()) continue;

        loadedDate.current = date;
        setNote(data.todayNote || "");
        setYesterdayNote(data.yesterdayNote || "");
        setStaleDate(false);
        break;
      }
    } catch (error) {
      setLoadFailed(true);
      console.error("Failed to fetch notes");
    } finally {
      loadingNotes.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchNotes();
  }, [fetchNotes]);

  const savePendingEdit = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = undefined;
    const edit = pendingEdit.current;
    pendingEdit.current = null;
    if (!edit) return saveQueue.current;
    const revision = editRevision.current;

    // An older POST must finish before a later DELETE (or the note could
    // reappear). Queue both operations in the order they were flushed.
    saveQueue.current = saveQueue.current.then(async () => {
      try {
        const response = edit.note.trim()
          ? await fetch("/api/daily-note", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(edit),
            })
          : await fetch(`/api/daily-note?date=${edit.date}`, {
              method: "DELETE",
            });
        if (!response.ok) throw new Error("Failed to save note");
        setSaveFailed(false);
      } catch {
        // A later blur or the retry button can send this edit again, but never
        // resurrect it over new input.
        if (revision === editRevision.current) {
          pendingEdit.current = edit;
          setSaveFailed(true);
        }
        console.error("Failed to save note");
      }
    });
    return saveQueue.current;
  }, []);

  const refreshDate = useCallback(async () => {
    if (!loadedDate.current || switchingDate.current || loadingNotes.current)
      return;
    if (loadedDate.current === getLocalDateString()) {
      setStaleDate(false);
      return;
    }

    switchingDate.current = true;
    setStaleDate(true);
    setLoading(true);
    try {
      // Finish any prior-day write before reading the next day's plan. If
      // it fails, retain the pending edit and retry button instead of
      // discarding it or assigning the old text to the new date.
      await savePendingEdit();
      if (!pendingEdit.current) await fetchNotes();
    } finally {
      switchingDate.current = false;
      setLoading(false);
    }
  }, [fetchNotes, savePendingEdit]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const checkDate = () => {
      clearTimeout(timer);
      void refreshDate();
      const now = new Date();
      const midnight = new Date(
        now.getFullYear(),
        now.getMonth(),
        now.getDate() + 1
      );
      timer = setTimeout(checkDate, midnight.getTime() - now.getTime());
    };

    // Timers can be throttled in background tabs; check the date again
    // when the user returns, and reschedule for the actual local midnight.
    checkDate();
    window.addEventListener("focus", checkDate);
    document.addEventListener("visibilitychange", checkDate);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("focus", checkDate);
      document.removeEventListener("visibilitychange", checkDate);
    };
  }, [refreshDate]);

  useEffect(() => () => clearTimeout(saveTimer.current), []);

  function editNote(value: string) {
    if (value.length > 280) return;
    const date = loadedDate.current;
    if (!date || date !== getLocalDateString() || switchingDate.current) {
      void refreshDate();
      return;
    }
    setNote(value);
    // Loading an existing note never queues a save. Blur and the debounce
    // share one pending edit, so either can flush it, but not both.
    editRevision.current++;
    pendingEdit.current = { note: value, date };
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void savePendingEdit(), 500);
  }

  if (loading) {
    return (
      <div className="px-frame bg-[var(--card)] p-6">
        <div className="h-5 w-40 bg-[var(--card-muted)] rounded animate-pulse mb-4" />
        <div className="space-y-2">
          <div className="h-4 bg-[var(--card-muted)] rounded animate-pulse w-3/4" />
          <div className="h-4 bg-[var(--card-muted)] rounded animate-pulse w-1/2" />
        </div>
      </div>
    );
  }

  // An empty box here would look like an empty note, and typing in it would
  // overwrite the saved note that failed to load.
  if (loadFailed) {
    return (
      <div className="px-frame bg-[var(--card)] p-6">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          {t("title")}
        </h2>
        <p role="alert" className="my-4 text-sm text-[var(--destructive)]">
          {t("loadFailed")}
        </p>
        <button
          type="button"
          onClick={() => void fetchNotes()}
          className="px-btn px-btn-sm px-btn-ghost"
        >
          {t("tryAgain")}
        </button>
      </div>
    );
  }

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="m-3 w-40 rounded mb-4 ml-0">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          {t("title")}
        </h2>

        <p className="text-sm text-[var(--muted-foreground)]">
          {t("description")}
        </p>
      </div>
      <div className="space-y-2">
        <textarea
          value={note}
          disabled={staleDate}
          onChange={(e) => editNote(e.target.value)}
          onBlur={() => void savePendingEdit()}
          placeholder={t("placeholder")}
          aria-label={t("ariaLabel")}
          rows={3}
          className="w-full resize-y rounded-md border border-[var(--border)] bg-[var(--control)] p-2 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] transition-colors focus:border-[var(--focus-ring)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        />

        <div className="mt-2 flex items-center justify-between">
          <p className="text-xs text-[var(--muted-foreground)]">
            {t("autoSave")}
          </p>
          <p className="text-xs text-[var(--muted-foreground)]">
            {note.length}/280
          </p>
        </div>

        {saveFailed && (
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p role="alert" className="text-xs text-[var(--destructive)]">
              {t("saveFailed")}
            </p>
            <button
              type="button"
              onClick={() =>
                void (staleDate ? refreshDate() : savePendingEdit())
              }
              className="px-btn px-btn-sm px-btn-ghost"
            >
              {t("tryAgain")}
            </button>
          </div>
        )}

        <div className="mt-4 rounded-md bg-[var(--control)] p-3">
          <button
            type="button"
            className="text-xs text-[var(--muted-foreground)] cursor-pointer text-left"
            onClick={() => setShowYesterday((prev) => !prev)}
            aria-expanded={showYesterday}
          >
            {t("yesterdayPrompt")}
          </button>
          {showYesterday && (
            <p className="mt-1 text-sm text-[var(--foreground)]">
              {yesterdayNote || t("yesterdayEmpty")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
