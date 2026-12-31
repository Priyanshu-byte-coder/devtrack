"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { shareUrl } from "@/lib/gamification/share-text";

/** Ways to post a profile link: the phone's share sheet, X, LinkedIn and WhatsApp. */
export default function ShareLinks({
  username,
  text,
  url,
  main = false,
}: {
  username: string;
  text: string;
  url: string;
  /** The share sheet is this section's main button. */
  main?: boolean;
}) {
  const t = useTranslations("settings.share");
  const [canUseNativeShare, setCanUseNativeShare] = useState(false);

  useEffect(() => {
    setCanUseNativeShare("share" in navigator);
  }, []);

  const handleNativeShare = async () => {
    try {
      await navigator.share({
        title: `${username} on DevTrack`,
        text,
        url: shareUrl(url, "native"),
      });
    } catch (error) {
      if ((error as DOMException).name !== "AbortError") {
        toast.error(t("failedOpenShareSheet"));
      }
    }
  };

  return (
    <>
      {canUseNativeShare && (
        <button
          type="button"
          onClick={handleNativeShare}
          aria-label={t("nativeShareAria", { username })}
          className={main ? "nd-btn" : "nd-line nd-chip pf-line-gold"}
        >
          {t("share")}
        </button>
      )}
      <a
        href={`https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl(url, "x"))}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("shareOnXAria", { username })}
        className="nd-line nd-chip pf-line-white"
      >
        <span aria-hidden="true">𝕏</span>
        {t("post")}
      </a>
      <a
        href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl(url, "linkedin"))}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("shareOnLinkedInAria", { username })}
        className="nd-line nd-chip pf-line-blue"
      >
        <span aria-hidden="true">in</span>
        {t("linkedIn")}
      </a>
      <a
        href={`https://wa.me/?text=${encodeURIComponent(`${text} ${shareUrl(url, "whatsapp")}`)}`}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t("shareOnWhatsAppAria", { username })}
        className="nd-line nd-chip pf-line-green"
      >
        WhatsApp
      </a>
    </>
  );
}
