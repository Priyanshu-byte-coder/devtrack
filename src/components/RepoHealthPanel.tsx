"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { useTranslations } from "next-intl";
import Link from "@/components/Link";
import RepoHealthBreakdown from "@/components/repo-health/RepoHealthBreakdown";
import { GRADE_TEXT } from "@/components/repo-health/grade-tone";
import type { RepoHealthScore } from "@/types/repo-health";
import { cn } from "@/lib/utils";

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
      className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="health-panel-title"
    >
      <div
        className="absolute inset-0 bg-black/60"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        className="px-frame relative z-10 m-0 max-h-[90vh] w-full max-w-md overflow-y-auto bg-[var(--card)] p-5 sm:m-1 sm:p-6"
      >
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2
              id="health-panel-title"
              className="font-pixel text-sm uppercase tracking-[0.08em] text-[var(--card-foreground)]"
            >
              {t("healthPanel.title")}
            </h2>
            <p
              className="mt-1 truncate text-sm text-[var(--muted-foreground)]"
              title={health.repo}
            >
              {shortName}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span
              className={cn(
                "font-pixel text-2xl leading-none",
                GRADE_TEXT[health.grade] ?? GRADE_TEXT.red
              )}
            >
              {health.score}
            </span>
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center border-2 border-[var(--border)] text-[var(--muted-foreground)] transition-colors hover:border-accent/50 hover:text-[var(--card-foreground)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
              aria-label={t("healthPanel.closePanel")}
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>
        </div>
        {(s.prStatsSampled || s.prStatsIncomplete) && (
          <p className="mb-4 text-xs text-[var(--muted-foreground)]">
            {s.prStatsIncomplete
              ? tHealth("prStatsIncomplete")
              : tHealth("prStatsSampled")}
          </p>
        )}

        <RepoHealthBreakdown signals={s} showHeading={false} />

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-4">
          <p className="text-xs text-[var(--muted-foreground)]">
            {t("healthPanel.footer", { days })}
          </p>
          <Link
            href={`/dashboard/repo-health?repo=${encodeURIComponent(health.repo)}`}
            className="shrink-0 text-xs font-medium text-[var(--accent)] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--focus-ring)]"
          >
            {t("healthPanel.fullAnalysis")}
          </Link>
        </div>
      </div>
    </div>
  );
}
