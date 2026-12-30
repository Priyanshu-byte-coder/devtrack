"use client";

import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";

interface CopyLinkButtonProps {
  url: string;
  /** Replaces the default look. */
  className?: string;
}

export default function CopyLinkButton({
  url,
  className = "inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium rounded-md border border-[var(--border)] bg-[var(--card)] text-[var(--foreground)] shadow-sm hover:bg-[var(--control)] focus-visible:ring-2 focus-visible:ring-indigo-500 transition-colors",
}: CopyLinkButtonProps) {
  const t = useTranslations("settings.share");
  const { copy, isCopied } = useCopyToClipboard();

  const handleCopy = async () => {
    if (await copy(url)) {
      toast.success(t("linkCopied"), { duration: 2000 });
    } else {
      toast.error(t("copyLinkFailed"));
    }
  };

  return (
    <button
      onClick={handleCopy}
      type="button"
      aria-label={t("copyProfileLink")}
      title={t("copyProfileLink")}
      className={className}
    >
      <CopyFeedback
        copied={isCopied()}
        label={t("copyLink")}
        copiedLabel={t("linkCopied")}
      />
    </button>
  );
}
