"use client";

import { Plus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import {
  DESTINATION_MAX,
  NAME_MAX,
  NOTE_MAX,
  parseLinkInput,
  shortUrl,
  taggedUrl,
  toSlug,
  type LinkField,
} from "@/lib/admin/links";
import { signInHref } from "@/lib/sign-in-href";
import { adminPost } from "./post";

export const NEW_LINK_ID = "new-link";

/** One spelling per place, so its sign-ups add up in one row. */
const PRESETS = [
  { label: "WhatsApp", source: "whatsapp", medium: "community" },
  { label: "LinkedIn", source: "linkedin", medium: "social" },
  { label: "X", source: "x", medium: "social" },
  { label: "Instagram", source: "instagram", medium: "social" },
  { label: "Discord", source: "discord", medium: "community" },
  { label: "Email", source: "email", medium: "email" },
  { label: "Reddit", source: "reddit", medium: "social" },
];

type Values = Record<LinkField, string>;
type Errors = Partial<Values>;

const EMPTY: Values = {
  name: "",
  destination: "/",
  source: "",
  medium: "",
  campaign: "",
  code: "",
  note: "",
};

const FIELDS: Record<LinkField, { label: string; hint?: string; max: number }> =
  {
    name: { label: "Name", hint: "Only admins see it.", max: NAME_MAX },
    destination: {
      label: "Destination",
      hint: "A page on this site, like /leaderboard.",
      // A full address is accepted too, and cut to its path.
      max: DESTINATION_MAX + 100,
    },
    source: { label: "Source", max: 40 },
    medium: { label: "Medium", max: 40 },
    campaign: {
      label: "Campaign",
      hint: "Use the same one for every link of a campaign.",
      max: 40,
    },
    code: {
      label: "Short code",
      hint: "Can't be changed or used again later.",
      max: 32,
    },
    note: { label: "Note", hint: "Optional.", max: NOTE_MAX },
  };

export default function NewLinkButton({ origin }: { origin: string }) {
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [values, setValues] = useState(EMPTY);
  /** Typed by hand, so the name no longer changes it. */
  const [ownCode, setOwnCode] = useState(false);
  const [checked, setChecked] = useState(false);
  const [refused, setRefused] = useState<Errors>({});
  const [failure, setFailure] = useState<{
    error: string;
    signIn: boolean;
  } | null>(null);
  const [saving, setSaving] = useState(false);

  const parsed = parseLinkInput(values, origin);
  const invalid: Errors = parsed.ok ? {} : parsed.errors;
  const errors: Errors = { ...(checked ? invalid : {}), ...refused };

  const change = (next: Partial<Values>) => {
    setValues((current) => ({ ...current, ...next }));
    setRefused({});
    setFailure(null);
  };

  const edit = (field: LinkField, value: string) => {
    if (field === "code") setOwnCode(value !== "");
    change({
      [field]: value,
      ...(field === "name" && !ownCode && { code: toSlug(value) }),
    });
  };

  const focusFirst = (wrong: Errors) => {
    const field = (Object.keys(FIELDS) as LinkField[]).find((f) => wrong[f]);
    if (field) document.getElementById(`${id}-${field}`)?.focus();
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setChecked(true);
    if (!parsed.ok) {
      focusFirst(invalid);
      return;
    }
    setSaving(true);
    setFailure(null);
    const result = await adminPost("/api/admin/links", parsed.link);
    setSaving(false);
    if (!result.ok) {
      setRefused(result.errors ?? {});
      setFailure(result);
      focusFirst(result.errors ?? {});
      // Some browsers close a dialog on the second Escape whatever we do.
      if (!dialog.current?.open) toast.error(result.error);
      return;
    }
    dialog.current?.close();
    setValues(EMPTY);
    setOwnCode(false);
    setChecked(false);
    toast.success("Link created");
    router.refresh();
  };

  const input = (field: LinkField) => {
    const { label, hint, max } = FIELDS[field];
    const inputId = `${id}-${field}`;
    const error = errors[field];
    const described = [error && `${inputId}-error`, hint && `${inputId}-hint`]
      .filter(Boolean)
      .join(" ");
    return (
      <div className="adm-field">
        <label htmlFor={inputId}>{label}</label>
        <input
          id={inputId}
          className="adm-input"
          value={values[field]}
          onChange={(event) => edit(field, event.target.value)}
          maxLength={max}
          autoComplete="off"
          autoCapitalize={
            field === "name" || field === "note" ? "sentences" : "none"
          }
          spellCheck={field === "name" || field === "note"}
          aria-required={field !== "note"}
          aria-invalid={error ? true : undefined}
          aria-describedby={described || undefined}
        />
        {error && (
          <p id={`${inputId}-error`} className="adm-error">
            {error}
          </p>
        )}
        {hint && (
          <p id={`${inputId}-hint`} className="adm-hint">
            {hint}
          </p>
        )}
      </div>
    );
  };

  const preset = PRESETS.find(
    ({ source, medium }) => values.source === source && values.medium === medium
  );

  return (
    <>
      <button
        id={NEW_LINK_ID}
        type="button"
        className="adm-btn"
        data-primary
        onClick={() => dialog.current?.showModal()}
      >
        <Plus aria-hidden="true" />
        New link
      </button>
      <dialog
        ref={dialog}
        className="adm-dialog"
        data-wide
        aria-labelledby={`${id}-title`}
        onCancel={(event) => {
          if (saving) event.preventDefault();
        }}
      >
        <form onSubmit={(event) => void submit(event)} noValidate>
          <h2 id={`${id}-title`}>New link</h2>
          {input("name")}
          {input("destination")}
          <div
            role="group"
            aria-labelledby={`${id}-place`}
            className="adm-field"
          >
            <span id={`${id}-place`} className="adm-field__name">
              Where will you post it?
            </span>
            <div className="adm-presets">
              {PRESETS.map((place) => (
                <button
                  key={place.label}
                  type="button"
                  className="adm-btn"
                  aria-pressed={place === preset}
                  onClick={() =>
                    change({ source: place.source, medium: place.medium })
                  }
                >
                  {place.label}
                </button>
              ))}
              <button
                type="button"
                className="adm-btn"
                aria-pressed={!preset && values.source !== ""}
                onClick={() => {
                  if (preset) change({ source: "", medium: "" });
                  document.getElementById(`${id}-source`)?.focus();
                }}
              >
                Other
              </button>
            </div>
          </div>
          <div className="adm-pair">
            {input("source")}
            {input("medium")}
          </div>
          <div className="adm-pair">
            {input("campaign")}
            {input("code")}
          </div>
          {input("note")}

          <dl className="adm-preview">
            <dt>Short link</dt>
            <dd>
              {invalid.code
                ? "Needs a name or a short code"
                : shortUrl(origin, values.code.trim().toLowerCase())}
            </dd>
            <dt>Full link</dt>
            <dd>
              {parsed.ok
                ? taggedUrl(origin, parsed.link)
                : "Needs the fields above"}
            </dd>
          </dl>

          {failure && (
            <p role="alert" className="adm-error">
              {failure.error}{" "}
              {failure.signIn && (
                <a className="adm-link" href={signInHref("/admin/links")}>
                  Sign in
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
              {saving ? "Saving" : "Create link"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
