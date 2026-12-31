"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "@/components/Link";
import RepoHealthBreakdown from "@/components/repo-health/RepoHealthBreakdown";
import { GRADE_COLOR } from "@/components/repo-health/grade-tone";
import { Hearts } from "@/components/repo-health/Heart";
import type { RepoHealthScore } from "@/types/repo-health";

interface Props {
  health: RepoHealthScore;
  isOpen: boolean;
  onClose: () => void;
  /** The window the score was computed for, in days. */
  days?: number;
}

const FOCUSABLE =
  'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * The dashboard's health breakdown for one repository. The rows are the same
 * as on the full explorer page (RepoHealthBreakdown), so the two never show
 * different points for the same score.
 */
export default function RepoHealthPanel({
  health,
  isOpen,
  onClose,
  days = 30,
}: Props) {
  const t = useTranslations("repositories");
  const tHealth = useTranslations("repoHealth");
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
        return;
      }
      // Keep Tab inside the dialog while it is open.
      if (e.key === "Tab" && dialogRef.current) {
        const items =
          dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE);
        if (items.length === 0) return;
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          last.focus();
          e.preventDefault();
        } else if (!e.shiftKey && document.activeElement === last) {
          first.focus();
          e.preventDefault();
        }
      }
    };

    document.addEventListener("keydown", handler);

    return () => {
      document.removeEventListener("keydown", handler);
    };
  }, [onClose]);

  // Move focus into the dialog when it opens and give it back on close.
  useEffect(() => {
    if (!isOpen) return;
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, [isOpen]);

  if (!isOpen) return null;
  const s = health.signals;
  const shortName = health.repo.split("/")[1] ?? health.repo;

  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center p-3 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="health-panel-title"
    >
      <div
        className="absolute inset-0 bg-black/75"
        onClick={onClose}
        aria-hidden="true"
      />
      <div ref={dialogRef} className="nd-panel health-dialog">
        <div className="mb-7 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id="health-panel-title" className="nd-h3">
              {t("healthPanel.title")}
            </h2>
            <p
              className="mt-2 break-words text-lg font-semibold text-[var(--foreground)]"
              title={health.repo}
            >
              {shortName}
            </p>
            <p className="mt-3 flex items-center gap-4">
              <b
                className="font-[family-name:var(--font-game)] text-6xl font-normal leading-[0.7]"
                style={{
                  color: `oklch(from ${GRADE_COLOR[health.grade] ?? GRADE_COLOR.red} min(l, var(--text-l)) c h)`,
                }}
              >
                {health.score}
              </b>
              <Hearts score={health.score} />
            </p>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="dash-close"
            aria-label={t("healthPanel.closePanel")}
          >
            <X aria-hidden="true" />
          </button>
        </div>
        {(s.prStatsSampled || s.prStatsIncomplete) && (
          <p className="nd-note mb-5">
            {s.prStatsIncomplete
              ? tHealth("prStatsIncomplete")
              : tHealth("prStatsSampled")}
          </p>
        )}

        <RepoHealthBreakdown signals={s} showHeading={false} />

        <p className="nd-note mt-3">{t("healthPanel.footer", { days })}</p>
        <Link
          href={`/dashboard/repo-health?repo=${encodeURIComponent(health.repo)}`}
          className="nd-btn nd-btn-alt mt-6"
          style={{ ["--line" as string]: "var(--c-red)" }}
        >
          {t("healthPanel.fullAnalysis")}
        </Link>
      </div>
    </div>
  );
}
