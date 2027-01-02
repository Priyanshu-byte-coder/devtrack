"use client";

import { Download } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { needsSignIn, signInAgainHref } from "./sign-in-again";

/**
 * Downloads the CSV. Not a plain link: an error would replace the panel with
 * raw JSON, and a second click would export, and log, the same thing twice.
 */
export default function ExportButton({ href }: { href: string }) {
  const [saving, setSaving] = useState(false);

  const download = async () => {
    setSaving(true);
    try {
      const response = await fetch(href);
      if (!response.ok) {
        const body: unknown = await response.json().catch(() => null);
        if (needsSignIn(response, body))
          toast.error("Your admin sign-in is over a day old.", {
            action: {
              label: "Sign in again",
              onClick: () => window.location.assign(signInAgainHref()),
            },
          });
        else toast.error("The export failed. Try again.");
        return;
      }
      const url = URL.createObjectURL(await response.blob());
      const link = document.createElement("a");
      link.download =
        /filename="([^"]+)"/.exec(
          response.headers.get("Content-Disposition") ?? ""
        )?.[1] ?? "devtrack-players.csv";
      link.href = url;
      link.click();
      // Not at once: some browsers start reading only after the click.
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch {
      toast.error("Couldn't reach DevTrack. Check your connection.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <button
      type="button"
      className="adm-btn"
      disabled={saving}
      onClick={download}
    >
      <Download aria-hidden="true" />
      {saving ? "Exporting" : "Export CSV"}
    </button>
  );
}
