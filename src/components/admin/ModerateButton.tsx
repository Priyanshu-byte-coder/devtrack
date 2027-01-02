"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";

const COPY = {
  hide: {
    button: "Hide from leaderboard",
    effects: [
      "They leave every leaderboard and can't opt back in.",
      "Their account, dashboard and data stay as they are.",
      "You can undo this at any time.",
    ],
    done: "is hidden from the leaderboard",
  },
  restore: {
    button: "Restore to leaderboard",
    effects: [
      "They can appear on leaderboards again.",
      "If they had opted out themselves, they stay off until they opt in.",
    ],
    done: "is restored",
  },
};

/** Hides or restores a player, after asking why. */
export default function ModerateButton({
  action,
  id,
  login,
}: {
  action: "hide" | "restore";
  id: string;
  login: string;
}) {
  const copy = COPY[action];
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const reasonId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (form: FormData) => {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(
        `/api/admin/players/${encodeURIComponent(id)}/${action}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ reason: form.get("reason") }),
        }
      );
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        setError(body?.error ?? "Something went wrong. Try again.");
        return;
      }
      dialog.current?.close();
      toast.success(`${login} ${copy.done}`);
      router.refresh();
    } catch {
      setError("Couldn't reach DevTrack. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="adm-btn"
        data-danger={action === "hide" || undefined}
        aria-label={`${copy.button}: ${login}`}
        onClick={() => {
          setError(null);
          dialog.current?.showModal();
        }}
      >
        {copy.button}
      </button>
      <dialog ref={dialog} className="adm-dialog" aria-labelledby={titleId}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          <h2 id={titleId}>
            {action === "hide" ? "Hide" : "Restore"} {login}?
          </h2>
          <ul>
            {copy.effects.map((effect) => (
              <li key={effect}>{effect}</li>
            ))}
          </ul>
          <label htmlFor={reasonId}>Reason, for the admin log</label>
          <textarea
            id={reasonId}
            name="reason"
            className="adm-input"
            required
            minLength={5}
            maxLength={500}
            rows={3}
          />
          {error && (
            <p role="alert" className="adm-error">
              {error}
            </p>
          )}
          <div className="adm-dialog__end">
            <button
              type="button"
              className="adm-btn"
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="adm-btn"
              data-primary
              disabled={saving}
            >
              {saving ? "Saving" : copy.button}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
