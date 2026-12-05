"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "next-intl";

export default function DailyNoteWidget() {
  const t = useTranslations("dashboardHomeWidgets.dailyNote");
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [yesterdayNote, setYesterdayNote] = useState("");
  const [showYesterday, setShowYesterday] = useState(false);

  useEffect(() => {
    const fetchNotes = async () => {
      try {
        setLoading(true);

        const response = await fetch("/api/daily-note");

        const data = await response.json();
        setNote(data.todayNote || "");
        setYesterdayNote(data.yesterdayNote || "");
      } catch (error) {
        console.error("Failed to fetch notes");
      } finally {
        setLoading(false);
      }
    };
    fetchNotes();
  }, []);

  // auto save with debounce
  // Wrapped in useCallback so the function reference is stable across renders.
  // Without this, the auto-save useEffect would capture a stale closure of
  // debounceFunction on any re-render that isn't caused by `note` changing,
  // silently saving the wrong value or skipping the save entirely.
  const debounceFunction = useCallback(async () => {
    if (!note.trim()) return;

    try {
      await fetch("/api/daily-note", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          note,
        }),
      });
    } catch (error) {
      console.error("Failed to save note");
    }
  }, [note]);

  useEffect(() => {
    const timeout = setTimeout(() => {
      debounceFunction();
    }, 500);
    return () => clearTimeout(timeout);
  }, [note, debounceFunction]);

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
          onChange={(e) => {
            if (e.target.value.length <= 280) {
              setNote(e.target.value);
            }
          }}
          onBlur={debounceFunction}
          placeholder={t("placeholder")}
          aria-label={t("textareaLabel")}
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

        <div className="mt-4 rounded-md bg-[var(--control)] p-3">
          <button
            type="button"
            className="text-xs text-[var(--muted-foreground)] cursor-pointer text-left"
            onClick={() => setShowYesterday((prev) => !prev)}
            aria-expanded={showYesterday}
          >
            {t("yesterdayToggle")}
          </button>
          {showYesterday && (
            <p className="mt-1 text-sm text-[var(--foreground)]">
              {yesterdayNote || t("noYesterdayPlan")}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
