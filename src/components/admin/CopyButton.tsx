"use client";

import { Check, Copy } from "lucide-react";
import { toast } from "sonner";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";

/** `of` says what the link belongs to, for screen readers. */
export default function CopyButton({
  text,
  label,
  of,
}: {
  text: string;
  label: string;
  of: string;
}) {
  const { copy, isCopied } = useCopyToClipboard();
  const copied = isCopied();
  const Icon = copied ? Check : Copy;
  return (
    <span className="adm-copy">
      <button
        type="button"
        className="adm-btn"
        aria-label={`${label}: ${of}`}
        onClick={async () => {
          if (!(await copy(text)))
            toast.error(`Couldn't copy. The link is ${text}`);
        }}
      >
        <Icon aria-hidden="true" />
        {copied ? "Copied" : label}
      </button>
      <span role="status" className="sr-only">
        {copied ? "Copied" : ""}
      </span>
    </span>
  );
}
