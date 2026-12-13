"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { AlertTriangle, CheckCircle2, Clock, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAccount } from "@/components/AccountContext";
import { useSyncStatus } from "@/hooks/useSyncStatus";

function formatTimestamp(iso: string | null, locale: string): string | null {
  if (!iso) return null;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return null;
  try {
    return new Intl.DateTimeFormat(locale, {
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    }).format(new Date(parsed));
  } catch {
    return new Date(parsed).toISOString();
  }
}

/**
 * Compact arcade-styled sync status bar for the signed-in dashboard.
 * Surfaces current sync status, last successful sync timestamp, in-progress
 * activity, rate-limit/retry countdowns, and sanitized errors.
 */
export default function SyncStatusPanel() {
  const t = useTranslations("dashboard.syncStatus");
  const locale = useLocale();
  const router = useRouter();
  const { selectedAccount } = useAccount();
  const { data, loading, error, inProgress, triggerSync } =
    useSyncStatus(selectedAccount);

  const handleManualSync = useCallback(async () => {
    if (inProgress) return;
    const result = await triggerSync();
    if (result.ok) {
      if (result.alreadySyncing) {
        toast.info(t("alreadySyncing"));
      } else if ((result.partialErrorsCount ?? 0) > 0) {
        router.refresh();
        const showWarning = toast.warning ?? toast.info ?? toast.success;
        showWarning(
          t("syncPartialWarning", { count: result.partialErrorsCount ?? 1 })
        );
      } else {
        router.refresh();
        toast.success(
          result.notModified && (result.commitsInserted ?? 0) === 0
            ? t("upToDate")
            : t("syncComplete")
        );
      }
    } else if (result.rateLimited) {
      toast.error(t("rateLimitedTitle"));
    } else {
      toast.error(result.errorMessage || t("syncFailed"));
    }
  }, [inProgress, router, t, triggerSync]);

  if (loading && !data) {
    return (
      <section
        aria-label={t("regionAria")}
        aria-busy="true"
        className="px-frame flex flex-wrap items-center justify-between gap-3 bg-[var(--card)] px-4 py-2.5 text-xs text-[var(--muted-foreground)]"
      >
        <div className="flex items-center gap-2">
          <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
          <span className="font-pixel text-[10px] uppercase tracking-[0.14em]">
            {t("loading")}
          </span>
        </div>
      </section>
    );
  }

  const status = inProgress
    ? "syncing"
    : (data?.status ?? (error ? "error" : "idle"));
  const lastSyncedFormatted = formatTimestamp(
    data?.lastSyncedAt ?? null,
    locale
  );
  const retryTimeFormatted = formatTimestamp(
    data?.nextRetryAt ?? data?.rateLimitResetAt ?? null,
    locale
  );

  let statusLabel = t("statusIdle");
  let statusColor = "text-[var(--muted-foreground)]";
  let StatusIcon = Clock;

  if (status === "syncing") {
    statusLabel = t("statusSyncing");
    statusColor = "text-[var(--accent)]";
    StatusIcon = RefreshCw;
  } else if (status === "completed") {
    statusLabel = t("statusSynced");
    statusColor = "text-success";
    StatusIcon = CheckCircle2;
  } else if (status === "rate_limited") {
    statusLabel = t("statusRateLimited");
    statusColor = "text-warning";
    StatusIcon = AlertTriangle;
  } else if (status === "error") {
    statusLabel = t("statusError");
    statusColor = "text-[var(--destructive)]";
    StatusIcon = AlertTriangle;
  }

  const errorMessage =
    status === "error" ? (data?.lastError ?? error ?? t("syncFailed")) : null;

  return (
    <section
      aria-label={t("regionAria")}
      aria-busy={inProgress || undefined}
      className="px-frame flex flex-wrap items-center justify-between gap-3 bg-[var(--card)] px-4 py-2.5 text-xs"
    >
      <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-1">
        <span
          className={`inline-flex items-center gap-1.5 font-pixel text-[10px] uppercase tracking-[0.14em] ${statusColor}`}
        >
          <StatusIcon
            className={`h-3.5 w-3.5 shrink-0 ${status === "syncing" ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          {statusLabel}
        </span>

        <span className="text-[var(--muted-foreground)]">
          {lastSyncedFormatted
            ? t("lastSyncedAt", { time: lastSyncedFormatted })
            : t("neverSynced")}
        </span>

        {data && data.totalItemsSynced > 0 && (
          <span className="text-[var(--muted-foreground)]">
            {t("commitsSynced", { count: data.totalItemsSynced })}
          </span>
        )}

        {status === "rate_limited" && (
          <span role="status" className="text-warning">
            {retryTimeFormatted
              ? t("retryAt", { time: retryTimeFormatted })
              : t("retrySoon")}
          </span>
        )}

        {status !== "rate_limited" &&
          data?.rateLimitRemaining !== null &&
          data?.rateLimitRemaining !== undefined &&
          data.rateLimitRemaining < 100 && (
            <span className="text-[var(--muted-foreground)]">
              {t("quotaRemaining", { count: data.rateLimitRemaining })}
            </span>
          )}

        {errorMessage && (
          <span role="alert" className="text-[var(--destructive)]">
            {errorMessage}
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={() => void handleManualSync()}
        disabled={inProgress}
        className="px-btn-sm shrink-0 bg-[var(--control)] text-[var(--foreground)] hover:bg-[var(--control-hover)] disabled:opacity-60"
      >
        <RefreshCw
          className={`h-3.5 w-3.5 ${inProgress ? "animate-spin" : ""}`}
          aria-hidden="true"
        />
        <span>{inProgress ? t("syncingButton") : t("syncNow")}</span>
      </button>
    </section>
  );
}
