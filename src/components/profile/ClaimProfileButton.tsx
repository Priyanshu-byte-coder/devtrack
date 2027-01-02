"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { setFlag } from "@/components/claim/raise";
import { useUserSettings } from "@/hooks/useUserSettings";

/** Publishes the signed-in user's profile and joins the leaderboard. */
export default function ClaimProfileButton({ login }: { login: string }) {
  const t = useTranslations("claim");
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const { refetch } = useUserSettings();

  const claim = async () => {
    setSaving(true);
    let failure: "publishError" | "leaderboardBlocked" = "publishError";
    try {
      // Opting in to the leaderboard also makes the profile public.
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaderboard_opt_in: true }),
      });
      if (!res.ok) {
        const { code } = await res.json().catch(() => ({ code: undefined }));
        if (code === "leaderboard_blocked") failure = "leaderboardBlocked";
        throw new Error(String(res.status));
      }
      await refetch();
      setFlag("raised");
      toast.success(t("publishSuccess"));
      router.push(`/u/${login.toLowerCase()}`);
      router.refresh();
    } catch {
      toast.error(t(failure));
      setFlag("low");
      setSaving(false);
    }
  };

  return (
    <button
      type="button"
      onClick={claim}
      onPointerEnter={() => setFlag("near")}
      onPointerLeave={() => !saving && setFlag("low")}
      disabled={saving}
      className="nd-btn cl-go"
    >
      {saving ? t("publishing") : t("publishButton")}
    </button>
  );
}
