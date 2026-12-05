"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { toLocalDateString } from "@/lib/local-date";

const MAX_NOTE_LENGTH = 280;
const AUTOSAVE_DELAY_MS = 500;

export default function DailyNoteWidget() {
  const [loading, setLoading] = useState(false);
  const [note, setNote] = useState("");
  const [yesterdayNote, setYesterdayNote] = useState("");
  const [showYesterday, setShowYesterday] = useState(false);
  // Only user edits should trigger a save. Loading a note must not write it
  // straight back, and clearing the box must actually clear the stored note.
  const dirtyRef = useRef(false);

  useEffect(() => {
    const fetchNotes = async () => {
      try {
        setLoading(true);

        const date = toLocalDateString();
        const response = await fetch(`/api/daily-note?date=${date}`);
        if (!response.ok) throw new Error("Failed to fetch notes");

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

  const saveNote = useCallback(async (value: string) => {
    const date = toLocalDateString();
    const clearing = value.trim().length === 0;

    try {
      const response = await fetch(
        clearing ? `/api/daily-note?date=${date}` : "/api/daily-note",
        clearing
          ? { method: "DELETE" }
          : {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                note: value,
                date,
              }),
            }
      );
      if (!response.ok) throw new Error("Failed to save note");
      return true;
    } catch (error) {
      console.error("Failed to save note");
      return false;
    }
  }, []);

  const flushNote = useCallback(async () => {
    if (!dirtyRef.current) return;
    dirtyRef.current = false;
    const saved = await saveNote(note);
    // Keep the edit marked dirty when the request failed so the next blur or
    // edit retries instead of silently dropping the user's text.
    if (!saved) dirtyRef.current = true;
  }, [note, saveNote]);

  // Auto save with debounce. Wrapped in useCallback so the function reference
  // is stable across renders; the cleanup also prevents a stale value from
  // being saved after the user keeps typing.
  useEffect(() => {
    if (!dirtyRef.current) return;

    const timeout = setTimeout(() => {
      void flushNote();
    }, AUTOSAVE_DELAY_MS);

    return () => clearTimeout(timeout);
  }, [note, flushNote]);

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

        <p className="text-sm text-[var(--muted-foreground)]">
          Plan your coding session.
        </p>
      </div>
      <div className="space-y-2">
        <textarea
          value={note}
          onChange={(e) => {
            if (e.target.value.length <= MAX_NOTE_LENGTH) {
              dirtyRef.current = true;
              setNote(e.target.value);
            }
          }}
          onBlur={() => {
            void flushNote();
          }}
          placeholder="What will you code today?"
          aria-label="Today's coding plan"
          rows={3}
          className="w-full resize-y rounded-md border border-[var(--border)] bg-[var(--control)] p-2 text-[var(--foreground)] placeholder:text-[var(--muted-foreground)] transition-colors focus:border-[var(--focus-ring)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
        />

        <div className="mt-2 flex items-center justify-between">
          <p className="text-xs text-[var(--muted-foreground)]">
            Auto-saves automatically
          </p>
          <p className="text-xs text-[var(--muted-foreground)]">
            {note.length}/{MAX_NOTE_LENGTH}
          </p>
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
