"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAccount } from "@/components/AccountContext";
import { useSyncStatus } from "@/hooks/useSyncStatus";
import { syncDashboard } from "@/lib/dashboard-sync";

export default function SyncDataButton() {
  const t = useTranslations("dashboard");
  const { data: session } = useSession();
  const { selectedAccount } = useAccount();
  const { inProgress, triggerSync } = useSyncStatus(selectedAccount, {
    enabled: Boolean(session),
  });
  const [isSyncing, setIsSyncing] = useState(false);
  const syncing = useRef(false);
  const router = useRouter();
  const busy = isSyncing || inProgress;

  const handleSync = useCallback(async () => {
    if (syncing.current || busy) return;
    syncing.current = true;
    setIsSyncing(true);
    try {
      if (session) {
        const result = await triggerSync();
        if (!result.ok) {
          toast.error(
            result.rateLimited
              ? t("layoutBanners.rateLimitTitle")
              : t("syncButton.syncFailedToast")
          );
          return;
        }
        if (!result.alreadySyncing) {
          await syncDashboard();
          router.refresh();
        }
        if ((result.partialErrorsCount ?? 0) > 0) {
          const showWarning = toast.warning ?? toast.info ?? toast.success;
          showWarning(t("syncButton.partialToast"));
        } else {
          toast.success(t("syncButton.syncedToast"));
        }
        return;
      }

      await syncDashboard();
      router.refresh();
      toast.success(t("syncButton.syncedToast"));
    } catch (error) {
      console.error("Failed to sync dashboard data:", error);
      toast.error(t("syncButton.syncFailedToast"));
    } finally {
      syncing.current = false;
      setIsSyncing(false);
    }
  }, [busy, router, session, t, triggerSync]);

  return (
    <button
      onClick={() => void handleSync()}
      disabled={busy}
      aria-busy={busy || undefined}
      title={t("syncButton.title")}
      aria-label={t("syncButton.ariaLabel")}
      className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--control)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control-hover)] hover:text-[var(--foreground)] disabled:opacity-60"
    >
      <RefreshCw className={"h-4 w-4 " + (busy ? "animate-spin" : "")} />
    </button>
  );
}
