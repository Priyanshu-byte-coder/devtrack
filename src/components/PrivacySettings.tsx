"use client";

import { signOut } from "next-auth/react";
import { clearUserStorage } from "@/components/user-storage";
import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { serverMessage } from "@/i18n/server-message";
import { Download } from "lucide-react";
import Widget from "@/components/dashboard/Widget";
import { ShownError, shownMessage } from "@/lib/shown-error";

export default function PrivacySettings() {
  const t = useTranslations("settings.privacy");
  const locale = useLocale();
  const [downloading, setDownloading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [deleteConfirmText, setDeleteConfirmText] = useState("");
  const [deleteTouched, setDeleteTouched] = useState(false);
  const [message, setMessage] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  // ── Unique, instance-safe IDs (stable across SSR and hydration) ────────────
  const uid = useId();
  const ids = {
    exportHeading: `${uid}-export-heading`,
    exportDescription: `${uid}-export-description`,
    exportDetails: `${uid}-export-details`,
    deleteHeading: `${uid}-delete-heading`,
    deleteDescription: `${uid}-delete-description`,
    deletePanel: `${uid}-delete-panel`,
    deleteList: `${uid}-delete-list`,
    deleteInput: `${uid}-delete-confirm-input`,
    deleteInputHint: `${uid}-delete-confirm-hint`,
  };

  // Focus management for the delete confirmation flow
  const deleteTriggerRef = useRef<HTMLButtonElement>(null);
  const deleteInputRef = useRef<HTMLInputElement>(null);
  const wasConfirmOpen = useRef(false);

  useEffect(() => {
    if (showDeleteConfirm) {
      deleteInputRef.current?.focus();
    } else if (wasConfirmOpen.current) {
      deleteTriggerRef.current?.focus();
    }
    wasConfirmOpen.current = showDeleteConfirm;
  }, [showDeleteConfirm]);

  // Only flag the field as invalid after the user leaves it, so screen readers
  // don't announce "invalid" on every keystroke while "DELETE" is being typed.
  const deleteTextInvalid =
    deleteTouched &&
    deleteConfirmText.length > 0 &&
    deleteConfirmText !== "DELETE";

  /** Download a portable ZIP archive of all user-owned data. */
  async function handleExportZip() {
    setDownloading(true);
    setMessage(null);

    try {
      const res = await fetch("/api/user/export");

      if (res.status === 429) {
        const body = (await res.json().catch(() => ({}))) as {
          retryAfterSeconds?: number;
        };
        const mins = body.retryAfterSeconds
          ? Math.ceil(body.retryAfterSeconds / 60)
          : 60;
        setMessage({
          kind: "error",
          text: t("exportRateLimit", { minutes: mins }),
        });
        return;
      }

      if (!res.ok) {
        throw new Error("Export failed");
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `devtrack-export-${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);

      setMessage({ kind: "success", text: t("exportSuccess") });
    } catch {
      setMessage({
        kind: "error",
        text: t("exportFailed"),
      });
    } finally {
      setDownloading(false);
    }
  }

  async function handleDeleteAccount() {
    if (deleteConfirmText !== "DELETE") {
      setMessage({ kind: "error", text: t("deleteTypeConfirm") });
      return;
    }

    setDeleting(true);
    setMessage(null);

    try {
      const res = await fetch("/api/user/data-export", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmText: "DELETE" }),
      });

      if (!res.ok) {
        const data = await res.json();
        throw new ShownError(
          serverMessage(locale, data.error, t("deleteFailed"))
        );
      }

      clearUserStorage({ includeBookmarks: true });
      await signOut({ callbackUrl: "/" });
    } catch (err) {
      setMessage({
        kind: "error",
        text: shownMessage(err, t("deleteFailed")),
      });
      setDeleting(false);
    }
  }

  return (
    <Widget
      id="settings-privacy"
      headingId={`${uid}-privacy-heading`}
      title={t("title")}
    >
      {message && (
        <div
          // Errors interrupt (assertive); success is announced politely.
          role={message.kind === "error" ? "alert" : "status"}
          data-error={message.kind === "error" || undefined}
          className="set-result mb-8"
        >
          {message.text}
        </div>
      )}

      <div
        role="group"
        aria-labelledby={ids.exportHeading}
        className="set-group"
      >
        <h3 id={ids.exportHeading} className="nd-h3">
          {t("exportTitle")}
        </h3>
        <div className="nd-note grid gap-2">
          <p id={ids.exportDescription}>{t("exportDescription")}</p>
          <p id={ids.exportDetails}>{t("exportDetails")}</p>
        </div>
        <button
          type="button"
          onClick={handleExportZip}
          disabled={downloading}
          aria-busy={downloading}
          aria-label={
            downloading ? t("preparingZipAria") : t("downloadZipAria")
          }
          aria-describedby={`${ids.exportDescription} ${ids.exportDetails}`}
          className="nd-btn nd-btn-alt"
        >
          <Download aria-hidden="true" className="h-5 w-5" />
          {downloading ? t("preparingExport") : t("downloadZip")}
        </button>
      </div>

      <div
        role="group"
        aria-labelledby={ids.deleteHeading}
        className="set-group"
      >
        <h3 id={ids.deleteHeading} className="nd-h3">
          {t("deleteTitle")}
        </h3>
        <p id={ids.deleteDescription} className="nd-note">
          {t("deleteDescription")}
        </p>

        {!showDeleteConfirm ? (
          <button
            ref={deleteTriggerRef}
            type="button"
            onClick={() => setShowDeleteConfirm(true)}
            aria-expanded={false}
            aria-describedby={ids.deleteDescription}
            className="nd-btn nd-btn-alt"
            style={{ ["--line" as string]: "var(--c-red)" }}
          >
            {t("deleteAccountButton")}
          </button>
        ) : (
          <div
            id={ids.deletePanel}
            className="nd-panel set-group"
            style={{ ["--line" as string]: "var(--c-red)" }}
          >
            <p id={ids.deleteList} className="text-lg font-semibold">
              {t("deleteWarning")}
            </p>
            <ul
              aria-labelledby={ids.deleteList}
              className="grid list-[square] gap-1 pl-6 marker:text-[var(--c-red)]"
            >
              <li>{t("deleteItemAccount")}</li>
              <li>{t("deleteItemGoals")}</li>
              <li>{t("deleteItemMetrics")}</li>
              <li>{t("deleteItemWebhooks")}</li>
              <li>{t("deleteItemIntegrations")}</li>
            </ul>

            <div className="set-field">
              <label htmlFor={ids.deleteInput}>
                {t.rich("deleteConfirmPrompt", {
                  bold: (chunks) => <strong>{chunks}</strong>,
                })}
              </label>
              <div className="nd-field">
                <input
                  ref={deleteInputRef}
                  id={ids.deleteInput}
                  name="delete-confirmation"
                  type="text"
                  value={deleteConfirmText}
                  onChange={(e) => {
                    setDeleteConfirmText(e.target.value);
                    setDeleteTouched(false);
                  }}
                  onBlur={() => setDeleteTouched(true)}
                  placeholder="DELETE"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  required
                  disabled={deleting}
                  aria-invalid={deleteTextInvalid}
                  aria-describedby={ids.deleteInputHint}
                />
              </div>
              <p
                id={ids.deleteInputHint}
                className="nd-note"
                data-error={deleteTextInvalid || undefined}
              >
                {t("deleteConfirmHint")}
              </p>
            </div>
            <div className="nd-row">
              <button
                type="button"
                onClick={handleDeleteAccount}
                disabled={deleting || deleteConfirmText !== "DELETE"}
                aria-busy={deleting}
                data-danger
                className="nd-btn"
              >
                {deleting ? t("deleting") : t("confirmDelete")}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteConfirm(false);
                  setDeleteConfirmText("");
                  setDeleteTouched(false);
                }}
                disabled={deleting}
                className="nd-btn nd-btn-alt"
              >
                {t("cancel")}
              </button>
            </div>
          </div>
        )}
      </div>
    </Widget>
  );
}
