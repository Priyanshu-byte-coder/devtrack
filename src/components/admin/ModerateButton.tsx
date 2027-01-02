"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { needsSignIn, signInAgainHref } from "./sign-in-again";

const COPY = {
  hide: {
    button: "Hide from leaderboard",
    effects: [
      "They leave every leaderboard and can't opt back in.",
      "It stays that way if they delete their DevTrack account and sign up again with the same GitHub account.",
      "Their account, dashboard and data stay as they are.",
      "You can undo this at any time.",
    ],
    done: "Player hidden from the leaderboard",
  },
  restore: {
    button: "Restore to leaderboard",
    effects: [
      "They can appear on leaderboards again.",
      "If they had opted out themselves, before or while hidden, they stay off until they opt in.",
    ],
    done: "Player restored",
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
  const [signIn, setSignIn] = useState<string | null>(null);

  const clearError = () => {
    setError(null);
    setSignIn(null);
  };

  /** Closes the dialog, shows the new state, and keeps the focus on the page. */
  const finish = () => {
    if (dialog.current) {
      dialog.current.close();
      // The button that opened the dialog goes away with the old state.
      document.querySelector<HTMLElement>(".adm-main h1")?.focus();
    }
    router.refresh();
  };

  const fail = (message: string) => {
    if (dialog.current?.open) setError(message);
    // A browser can close the dialog on a second Escape, whatever we say.
    else toast.error(message);
  };

  const submit = async (form: FormData) => {
    setSaving(true);
    clearError();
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
        const message = body?.error ?? "Something went wrong. Try again.";
        if (response.status === 404 || response.status === 409) {
          // Someone else was first, or the player is gone: show what is true.
          finish();
          toast.error(message);
        } else if (needsSignIn(response, body)) {
          setSignIn(signInAgainHref());
          fail("Your admin sign-in is over a day old. Nothing was changed.");
        } else fail(message);
        return;
      }
      finish();
      // Without the name: toasts are outside the part Clarity masks.
      toast.success(copy.done);
    } catch {
      fail("Couldn't reach DevTrack. Check your connection and try again.");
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
          clearError();
          dialog.current?.showModal();
        }}
      >
        {copy.button}
      </button>
      <dialog
        ref={dialog}
        className="adm-dialog"
        aria-labelledby={titleId}
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
      >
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
              {error}{" "}
              {signIn && (
                // A new tab, so the reason typed here isn't lost.
                <a
                  href={signIn}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="adm-link"
                >
                  Sign in again in a new tab
                </a>
              )}
            </p>
          )}
          <div className="adm-dialog__end">
            <button
              type="button"
              className="adm-btn"
              disabled={saving}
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
