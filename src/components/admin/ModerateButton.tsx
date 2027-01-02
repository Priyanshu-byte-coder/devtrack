"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState } from "react";
import { toast } from "sonner";
import { send } from "./api";

const COPY = {
  hide: {
    verb: "Hide",
    button: "Hide from leaderboard",
    effects: [
      "They leave every leaderboard and can't opt back in.",
      "Their account, dashboard and data stay as they are.",
      "You can undo this at any time.",
    ],
    done: "hidden from the leaderboard",
  },
  restore: {
    verb: "Restore",
    button: "Restore to leaderboard",
    effects: [
      "They can appear on leaderboards again.",
      "If they had opted out themselves, they stay off until they opt in.",
    ],
    done: "restored",
  },
};

/** Hides or restores players, after asking why. Several change together. */
export default function ModerateButton({
  action,
  players,
  onDone,
}: {
  action: "hide" | "restore";
  players: readonly { id: string; login: string }[];
  onDone?: () => void;
}) {
  const copy = COPY[action];
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const reasonId = useId();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const many = players.length > 1;
  const who = many ? `${players.length} players` : players[0]?.login;

  const submit = async (form: FormData) => {
    setSaving(true);
    const reason = form.get("reason");
    const failed = many
      ? await send("/api/admin/players/bulk", "POST", {
          action,
          ids: players.map(({ id }) => id),
          reason,
        })
      : await send(
          `/api/admin/players/${encodeURIComponent(players[0].id)}/${action}`,
          "POST",
          { reason }
        );
    setSaving(false);
    setError(failed);
    if (failed) return;
    dialog.current?.close();
    toast.success(`${who} ${copy.done}`);
    onDone?.();
    router.refresh();
  };

  return (
    <>
      <button
        type="button"
        className="adm-btn"
        data-danger={action === "hide" || undefined}
        aria-label={`${copy.button}: ${who}`}
        onClick={() => {
          setError(null);
          dialog.current?.showModal();
        }}
      >
        {many ? copy.verb : copy.button}
      </button>
      <dialog ref={dialog} className="adm-dialog" aria-labelledby={titleId}>
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit(new FormData(event.currentTarget));
          }}
        >
          <h2 id={titleId}>
            {copy.verb} {who}?
          </h2>
          {many && (
            <p className="adm-names">
              {players.map(({ login }) => login).join(", ")}
            </p>
          )}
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
              {saving ? "Saving" : many ? `${copy.verb} ${who}` : copy.button}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
