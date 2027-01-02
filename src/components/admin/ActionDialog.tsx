"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { toastFailure, type Failure, type Result } from "./api";
import FailureText from "./FailureText";

/**
 * A button that says what will happen first, and can ask for a text. Every
 * change to a player goes through it: hide, restore, several at once, and check.
 */
export default function ActionDialog({
  label,
  name,
  danger,
  title,
  effects,
  field,
  submit,
  send,
  done,
  onDone,
  children,
}: {
  /** On the button. `name` is the longer one for screen readers. */
  label: string;
  name: string;
  danger?: boolean;
  title: string;
  effects: readonly string[];
  field?: { label: string; hint?: string; required?: boolean };
  submit: string;
  send: (text: string) => Promise<Result>;
  /** Without usernames: toasts are outside the part Clarity masks. */
  done: (answer: unknown) => string;
  onDone?: () => void;
  /** More about what is changed, under the title. */
  children?: ReactNode;
}) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<Failure | null>(null);

  /** Closes the dialog, shows the new state, and keeps the focus on the page. */
  const finish = () => {
    if (dialog.current) {
      dialog.current.close();
      // The button that opened the dialog often goes away with the old state.
      document.querySelector<HTMLElement>(".adm-main h1")?.focus();
    }
    router.refresh();
  };

  const save = async (form: FormData) => {
    setSaving(true);
    setFailure(null);
    const result = await send(String(form.get("text") ?? ""));
    const answer = result.ok
      ? await result.response.json().catch(() => null)
      : null;
    setSaving(false);
    if (result.ok) {
      finish();
      toast.success(done(answer));
      onDone?.();
    } else if (result.status === 404 || result.status === 409) {
      // Someone else was first, or the player is gone: show what is true.
      finish();
      toastFailure(result);
    } else if (dialog.current?.open) setFailure(result);
    // A browser can close the dialog on a second Escape, whatever we say.
    else toastFailure(result);
  };

  return (
    <>
      <button
        type="button"
        className="adm-btn"
        data-danger={danger || undefined}
        aria-label={name}
        onClick={() => {
          setFailure(null);
          dialog.current?.showModal();
        }}
      >
        {label}
      </button>
      <dialog
        ref={dialog}
        className="adm-dialog"
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <form
          onSubmit={(event) => {
            event.preventDefault();
            if (!saving) void save(new FormData(event.currentTarget));
          }}
        >
          <h2 id={`${id}-title`}>{title}</h2>
          {children}
          <ul>
            {effects.map((effect) => (
              <li key={effect}>{effect}</li>
            ))}
          </ul>
          {field && (
            <div className="adm-field">
              <label htmlFor={`${id}-text`}>{field.label}</label>
              <textarea
                id={`${id}-text`}
                name="text"
                className="adm-input"
                required={field.required}
                minLength={field.required ? 5 : undefined}
                maxLength={500}
                rows={3}
                aria-describedby={field.hint && `${id}-hint`}
              />
              {field.hint && (
                <p id={`${id}-hint`} className="adm-hint">
                  {field.hint}
                </p>
              )}
            </div>
          )}
          <FailureText failure={failure} />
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
              {saving ? "Saving" : submit}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
