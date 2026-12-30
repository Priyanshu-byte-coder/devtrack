"use client";

import { toast } from "sonner";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";

/** Copies the duel's Markdown summary, next to the plain link button. */
export default function CopyDuelSummaryButton({
  summary,
}: {
  summary: string;
}) {
  const { copy, isCopied } = useCopyToClipboard();

  const handleCopy = async () => {
    if (await copy(summary)) {
      toast.success("Markdown summary copied!", { duration: 2000 });
    } else {
      toast.error("Failed to copy Markdown summary.");
    }
  };

  return (
    <button
      onClick={handleCopy}
      type="button"
      aria-label="Copy Markdown summary"
      title="Copy Markdown summary"
      className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--card)] px-3 py-1.5 text-xs font-medium text-[var(--foreground)] shadow-sm transition-colors hover:bg-[var(--control)] focus-visible:ring-2 focus-visible:ring-indigo-500"
    >
      <CopyFeedback copied={isCopied()} label="Copy Markdown" />
    </button>
  );
}
