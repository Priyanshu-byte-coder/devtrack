"use client";

import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";

interface CopyGuideCodeProps {
  value: string;
}

export default function CopyGuideCode({ value }: CopyGuideCodeProps) {
  const t = useTranslations("common");
  const { copy, isCopied } = useCopyToClipboard();

  const handleCopy = async () => {
    const success = await copy(value);

    if (!success) {
      toast.error(t("copyMarkdownFailed"));
    }
  };

  const copied = isCopied();

  return (
    <button
      type="button"
      onClick={handleCopy}
      className="inline-flex items-center gap-2 border border-[var(--border)] bg-[var(--card)] px-3 py-2 font-pixel text-[10px] uppercase tracking-wider text-[var(--card-foreground)] transition-colors hover:bg-[var(--muted)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--ring)]"
    >
      <CopyFeedback copied={copied} label={t("copyReadmeSnippet")} />
    </button>
  );
}
