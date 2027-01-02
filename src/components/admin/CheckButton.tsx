"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { send } from "./api";
import Popover from "./Popover";

/** Marks a flagged player as checked, with a note, or takes the mark back. */
export default function CheckButton({
  id,
  login,
  checked,
}: {
  id: string;
  login: string;
  checked: boolean;
}) {
  const router = useRouter();
  const [saving, setSaving] = useState(false);

  const save = async (note?: FormDataEntryValue | null) => {
    setSaving(true);
    const failed = await send(
      `/api/admin/players/${encodeURIComponent(id)}/review`,
      "POST",
      { checked: !checked, note }
    );
    setSaving(false);
    if (failed) toast.error(failed);
    else
      toast.success(
        checked ? `${login} is back on the review list` : `${login} is checked`
      );
    router.refresh();
  };

  if (checked)
    return (
      <button
        type="button"
        className="adm-btn"
        disabled={saving}
        aria-label={`Put ${login} back on the review list`}
        onClick={() => void save()}
      >
        Put back on review
      </button>
    );

  return (
    <Popover label="Mark as checked">
      <form
        className="adm-save"
        onSubmit={(event) => {
          event.preventDefault();
          void save(new FormData(event.currentTarget).get("note"));
        }}
      >
        <label>
          Note (optional)
          <textarea
            className="adm-input"
            name="note"
            maxLength={500}
            rows={2}
          />
        </label>
        <p className="adm-note">
          {login} leaves the review list, and comes back if a new flag appears
          or their commits grow by half.
        </p>
        <button
          type="submit"
          className="adm-btn"
          data-primary
          disabled={saving}
        >
          {saving ? "Saving" : "Mark as checked"}
        </button>
      </form>
    </Popover>
  );
}
