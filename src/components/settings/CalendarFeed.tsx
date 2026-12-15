"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

// Section labels stay in English here, matching the Share Link section on
// the same settings page. The feed URL is shown only once right after
// generation/rotation; afterwards only whether a feed is active is known.
export default function CalendarFeed() {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [secret, setSecret] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch("/api/user/calendar-feed");
        if (!res.ok) throw new Error("API error");
        const data = (await res.json()) as { enabled?: boolean };
        if (!cancelled) setEnabled(Boolean(data.enabled));
      } catch {
        if (!cancelled) setEnabled(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleGenerate() {
    setBusy(true);
    try {
      const res = await fetch("/api/user/calendar-feed", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        secret?: string;
        error?: string;
      };
      if (!res.ok || !body.secret) {
        toast.error(body.error || "Could not generate a calendar feed URL.");
        return;
      }
      setSecret(body.secret);
      setEnabled(true);
      toast.success("New calendar feed URL generated. Copy it now.");
    } catch {
      toast.error("Could not generate a calendar feed URL.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRevoke() {
    setBusy(true);
    try {
      const res = await fetch("/api/user/calendar-feed", { method: "DELETE" });
      if (!res.ok) throw new Error("API error");
      setEnabled(false);
      setSecret(null);
      toast.success("Calendar feed URL revoked.");
    } catch {
      toast.error("Could not revoke the calendar feed URL.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCopy() {
    if (!secret) return;
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/api/calendar/${secret}`
      );
      toast.success("Copied");
    } catch {
      toast.error("Could not copy. Select the URL and copy it manually.");
    }
  }

  return (
    <div className="px-frame bg-[var(--card)] p-6">
      <div className="mb-4">
        <h2 className="font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          Calendar feed
        </h2>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Subscribe to your goal deadlines and milestone dates in Google or
          Apple Calendar. Anyone with the URL can read those dates, so treat it
          like a password.
        </p>
      </div>

      {enabled === null ? (
        <div
          role="status"
          aria-busy="true"
          className="h-20 rounded-lg skeleton-shimmer"
        />
      ) : (
        <div className="space-y-4">
          {secret ? (
            <div className="flex gap-2">
              <input
                readOnly
                aria-label="Calendar feed URL"
                value={`${window.location.origin}/api/calendar/${secret}`}
                className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm text-[var(--card-foreground)]"
              />
              <button
                type="button"
                onClick={() => void handleCopy()}
                className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors"
              >
                Copy
              </button>
            </div>
          ) : enabled ? (
            <p className="text-sm text-[var(--muted-foreground)]">
              A feed URL is active. Rotate it to get a new URL — the old one
              stops working immediately.
            </p>
          ) : null}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => void handleGenerate()}
              disabled={busy}
              className="rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-medium text-[var(--accent-foreground)] transition-opacity hover:opacity-90 disabled:opacity-60"
            >
              {enabled ? "Rotate URL" : "Generate feed URL"}
            </button>
            {enabled ? (
              <button
                type="button"
                onClick={() => void handleRevoke()}
                disabled={busy}
                className="rounded-lg border border-[var(--border)] bg-[var(--card-muted)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors disabled:opacity-60"
              >
                Revoke
              </button>
            ) : null}
          </div>
        </div>
      )}
    </div>
  );
}
