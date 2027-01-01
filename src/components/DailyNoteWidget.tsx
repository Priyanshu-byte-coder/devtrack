"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import Widget, { WidgetMessage } from "@/components/dashboard/Widget";
import WidgetSkeleton from "@/components/WidgetSkeleton";
import "@/components/dashboard/parts.css";

/**
 * The user's local date as YYYY-MM-DD, built from the browser's local
 * calendar fields. `toISOString()` would give the UTC date instead, which
 * is the bug in #4715: east of UTC the widget showed yesterday's plan as
 * today's and edits overwrote yesterday's note. Same helper shape as
 * TodayFocusHero's `getDateString`.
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

  useEffect(() => () => {
    void savePendingEdit();
  }, [savePendingEdit]);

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

  const retry = (onClick: () => void) => (
    <button
      type="button"
      onClick={onClick}
      className="nd-line nd-chip"
      style={{ ["--line" as string]: "var(--c-cyan)" }}
    >
      {t("tryAgain")}
    </button>
  );

  if (loading) {
    return (
      <WidgetSkeleton title={t("title")}>
        <div aria-hidden="true" className="dash-wait mt-4 h-40" />
      </WidgetSkeleton>
    );
  }

  // An empty box here would look like an empty note, and typing in it would
  // overwrite the saved note that failed to load.
  if (loadFailed) {
    return (
      <Widget title={t("title")} tone="var(--c-gold)">
        <WidgetMessage error action={retry(() => void fetchNotes())}>
          <p role="alert">{t("loadFailed")}</p>
        </WidgetMessage>
      </Widget>
    );
  }

  return (
    <Widget title={t("title")} tone="var(--c-gold)">
      <div className="dash-field">
        <div
          className="nd-field"
          style={{ ["--line" as string]: "var(--c-gold)" }}
        >
          <textarea
            value={note}
            disabled={staleDate}
            onChange={(e) => editNote(e.target.value)}
            onBlur={() => void savePendingEdit()}
            placeholder={t("placeholder")}
            aria-label={t("ariaLabel")}
            rows={3}
          />
        </div>
      </div>
      <div className="nd-note mt-3 flex justify-between gap-4">
        <p>{t("autoSave")}</p>
        <p>{note.length}/280</p>
      </div>

      {saveFailed && (
        <WidgetMessage
          error
          action={retry(() => void (staleDate ? refreshDate() : savePendingEdit()))}
        >
          <p role="alert">{t("saveFailed")}</p>
        </WidgetMessage>
      )}

      <button
        type="button"
        className="nd-link mt-3 min-h-11 text-left text-[17px]"
        onClick={() => setShowYesterday((prev) => !prev)}
        aria-expanded={showYesterday}
      >
        {t("yesterdayPrompt")}
      </button>
      {showYesterday && (
        <p className="mt-1 text-xl text-[var(--foreground)]">
          {yesterdayNote || t("yesterdayEmpty")}
        </p>
      )}
    </Widget>
  );
}
