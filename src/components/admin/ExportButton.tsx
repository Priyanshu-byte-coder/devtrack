"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { callAdmin, toastFailure } from "./api";

/**
 * Downloads the CSV. Not a plain link: an error would replace the panel with
 * raw JSON, and a second click would export, and log, the same thing twice.
 */
export default function ExportButton({ href }: { href: string }) {
  const [saving, setSaving] = useState(false);

  const download = async () => {
    const result = await callAdmin(href);
    if (!result.ok) return toastFailure(result);
    try {
      const url = URL.createObjectURL(await result.response.blob());
      const link = document.createElement("a");
      link.download =
        /filename="([^"]+)"/.exec(
          result.response.headers.get("Content-Disposition") ?? ""
        )?.[1] ?? "devtrack.csv";
      link.href = url;
      link.click();
      // Not at once: some browsers start reading only after the click.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error("The download stopped. Try again.");
    }
  };

  return (
    <button
      type="button"
      className="adm-btn"
      disabled={saving}
      onClick={async () => {
        setSaving(true);
        await download();
        setSaving(false);
      }}
    >
      <Download aria-hidden="true" />
      {saving ? "Exporting" : "Export CSV"}
    </button>
  );
}
