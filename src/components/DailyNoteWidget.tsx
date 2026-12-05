"use client";

import { useCallback, useEffect, useState } from "react";

function getLocalDate(): string {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export default function DailyNoteWidget() {
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [yesterdayNote, setYesterdayNote] = useState("");
  const [showYesterday, setShowYesterday] = useState(false);
  const [notesLoaded, setNotesLoaded] = useState(false);

  useEffect(() => {
    const fetchNotes = async () => {
      try {
        setLoading(true);
        const response = await fetch(`/api/daily-note?date=${encodeURIComponent(getLocalDate())}`);
        if (!response.ok) throw new Error("Failed to fetch daily notes");

        const data = await response.json();
        setNote(data.todayNote || "");
        setYesterdayNote(data.yesterdayNote || "");
        setNotesLoaded(true);
      } catch {
        console.error("Failed to fetch notes");
      } finally {
        setLoading(false);
      }
    };

    void fetchNotes();
  }, []);

  const saveNote = useCallback(async () => {
    if (!notesLoaded) return;

    try {
      const response = await fetch("/api/daily-note", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ note, date: getLocalDate() }),
      });
      if (!response.ok) throw new Error("Failed to save note");
    } catch {
      console.error("Failed to save note");
    }
  }, [note, notesLoaded]);

  useEffect(() => {
    if (!notesLoaded) return;
    const timeout = setTimeout(() => void saveNote(), 500);
    return () => clearTimeout(timeout);
  }, [note, notesLoaded, saveNote]);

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
          Today&apos;s Plan
        </h2>
        <p className="text-sm text-[var(--muted-foreground)]">Plan your coding session.</p>
      </div>
      <div className="space-y-2">
        <textarea
          value={note}
          onChange={(e) => {
            if (e.target.value.length <= 280) setNote(e.target.value);
          }}
          onBlur={() => void saveNote()}
          placeholder="What will you code today?"
          aria-label="Today's coding plan"
          rows={3}
          className="w-full resize-y rounded-md border border-[var(--border)] bg-[var(--control)] p-2 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] transition-colors focus:border-[var(--focus-ring)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        />
        <div className="mt-2 flex items-center justify-between">
          <p className="text-xs text-[var(--muted-foreground)]">Auto-saves automatically</p>
          <p className="text-xs text-[var(--muted-foreground)]">{note.length}/280</p>
        </div>
        <div className="mt-4 rounded-md bg-[var(--control)] p-3">
          <button
            type="button"
            className="text-xs text-[var(--muted-foreground)] cursor-pointer text-left"
            onClick={() => setShowYesterday((prev) => !prev)}
            aria-expanded={showYesterday}
          >
            Yesterday you planned to:
          </button>
          {showYesterday && (
            <p className="mt-1 text-sm text-[var(--foreground)]">
              {yesterdayNote || "No plan from yesterday"}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
