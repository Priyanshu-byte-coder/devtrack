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
      className="nd-btn nd-btn-alt gd-copy"
    >
      <CopyFeedback
        copied={copied}
        label={t("copyReadmeSnippet")}
        copiedClassName=""
      />
    </button>
  );
}
