"use client";

import { useCallback } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAccount } from "@/components/AccountContext";
import { useSyncStatus } from "@/hooks/useSyncStatus";

export default function SyncDataButton() {
  const t = useTranslations("dashboard");
  const { data: session } = useSession();
  const { selectedAccount } = useAccount();
  const { inProgress, triggerSync } = useSyncStatus(selectedAccount, {
    enabled: Boolean(session),
  });
  const router = useRouter();

  const handleSync = useCallback(async () => {
    if (inProgress) return;
    const result = await triggerSync();
    if (result.ok) {
      if (!result.alreadySyncing) {
        router.refresh();
      }
      if ((result.partialErrorsCount ?? 0) > 0) {
        const showWarning = toast.warning ?? toast.info ?? toast.success;
        showWarning(t("syncButton.partialToast"));
      } else {
        toast.success(t("syncButton.syncedToast"));
      }
    } else if (result.rateLimited) {
      toast.error(t("layoutBanners.rateLimitTitle"));
    } else {
      toast.error(t("syncButton.syncFailedToast"));
    }
  }, [inProgress, router, t, triggerSync]);

  return (
    <button
      onClick={() => void handleSync()}
      disabled={inProgress}
      aria-busy={inProgress || undefined}
      title={t("syncButton.title")}
      aria-label={t("syncButton.ariaLabel")}
      className="inline-flex items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--control)] p-2 text-[var(--muted-foreground)] transition-colors hover:bg-[var(--control-hover)] hover:text-[var(--foreground)] disabled:opacity-60"
    >
      <RefreshCw className={"h-4 w-4 " + (inProgress ? "animate-spin" : "")} />
    </button>
  );
}
