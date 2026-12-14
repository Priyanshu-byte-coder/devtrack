"use client";

import { syncDashboard } from "@/lib/dashboard-sync";
import { useState, useCallback, useRef } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";

export default function SyncDataButton() {
  const t = useTranslations("dashboard");
  const [isSyncing, setIsSyncing] = useState(false);
  const syncing = useRef(false);
  const router = useRouter();

  const handleSync = useCallback(async () => {
    if (syncing.current) return;
    syncing.current = true;
    setIsSyncing(true);
    try {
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
  }, [router, t]);

  return (
    <button
      onClick={handleSync}
      disabled={isSyncing}
      aria-busy={isSyncing}
      title={t("syncButton.title")}
      aria-label={t("syncButton.ariaLabel")}
      className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--control)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control-hover)] hover:text-[var(--foreground)] disabled:opacity-60"
    >
      <RefreshCw className={"h-4 w-4 " + (isSyncing ? "animate-spin" : "")} />
    </button>
  );
}
