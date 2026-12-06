"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useUserSettings } from "@/hooks/useUserSettings";

/** Publishes the signed-in user's profile and joins the leaderboard. */
export default function ClaimProfileButton({ login }: { login: string }) {
  const t = useTranslations("claim");
  const router = useRouter();
  const [saving, setSaving] = useState(false);
  const { refetch } = useUserSettings();

  const claim = async () => {
    setSaving(true);
    try {
      // Opting in to the leaderboard also makes the profile public.
      const res = await fetch("/api/user/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ leaderboard_opt_in: true }),
      });
      if (!res.ok) throw new Error(String(res.status));
      await refetch();
      toast.success(t("publishSuccess"));
      router.push(`/u/${login.toLowerCase()}`);
      router.refresh();
    } catch {
      toast.error(t("publishError"));
      setSaving(false);
    }
  };

  return (
    <Button onClick={claim} disabled={saving}>
      {saving ? t("publishing") : t("publishButton")}
    </Button>
  );
}
