"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { signInHref } from "@/lib/sign-in-href";
import { NEW_LINK_ID } from "./NewLinkButton";
import { adminPost } from "./post";

/** No question first: the other button undoes it. */
export default function ArchiveLinkButton({
  code,
  name,
  archived,
}: {
  code: string;
  name: string;
  archived: boolean;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const label = archived ? "Restore" : "Archive";

  const save = async () => {
    setSaving(true);
    const result = await adminPost(
      `/api/admin/links/${code}/${archived ? "restore" : "archive"}`
    );
    setSaving(false);
    if (result.ok) {
      toast.success(archived ? "Link restored" : "Link archived");
      // The row moves to the other table and takes this button with it.
      document.getElementById(NEW_LINK_ID)?.focus();
      router.refresh();
      return;
    }
    toast.error(
      result.error,
      result.signIn
        ? {
            action: {
              label: "Sign in",
              onClick: () => window.location.assign(signInHref("/admin/links")),
            },
          }
        : undefined
    );
  };

  return (
    <button
      type="button"
      className="adm-btn"
      aria-label={`${label}: ${name}`}
      disabled={saving}
      onClick={() => void save()}
    >
      {saving ? "Saving" : label}
    </button>
  );
}
