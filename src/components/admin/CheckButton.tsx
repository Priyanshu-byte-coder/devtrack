"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import ActionDialog from "./ActionDialog";
import type { Flag } from "@/lib/admin/types";
import { callAdmin, toastFailure } from "./api";

/** Marks a flagged player as checked, with a note, or takes the mark back. */
export default function CheckButton({
  id,
  login,
  flags,
  checked,
}: {
  id: string;
  login: string;
  /** The ones on screen: a check must not cover a flag nobody saw. */
  flags: readonly Flag[];
  checked: boolean;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const send = (note?: string) =>
    callAdmin(`/api/admin/players/${encodeURIComponent(id)}/review`, "POST", {
      checked: !checked,
      note,
      flags: checked ? undefined : flags,
    });

  if (!checked)
    return (
      <ActionDialog
        label="Mark as checked"
        name={`Mark as checked: ${login}`}
        title={`Mark ${login} as checked?`}
        effects={[
          "They leave the review list and stay on the leaderboard.",
          "They come back after 30 days, or sooner if a new flag appears or the numbers behind it grow by half.",
        ]}
        field={{ label: "Note (optional)" }}
        submit="Mark as checked"
        send={send}
        done={() => "Player marked as checked"}
      />
    );

  // No question first: the other button undoes it.
  return (
    <button
      type="button"
      className="adm-btn"
      disabled={saving}
      aria-label={`Put back on review: ${login}`}
      onClick={async () => {
        setSaving(true);
        const result = await send();
        setSaving(false);
        if (result.ok) {
          toast.success("Player is back on the review list");
          document.querySelector<HTMLElement>(".adm-main h1")?.focus();
        } else toastFailure(result);
        router.refresh();
      }}
    >
      Put back on review
    </button>
  );
}
