"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Download, QrCode } from "lucide-react";
import { useTranslations } from "next-intl";
import CopyLinkButton from "@/components/CopyLinkButton";
import { ProfileQrModal } from "@/components/ProfileQrModal";
import {
  buildShareText,
  shareUrl,
  type ShareRank,
} from "@/lib/gamification/share-text";

interface ShareProfileSectionProps {
  username: string;
  streak: number;
  profileUrl: string;
  /** The viewer owns this profile, so the post is written in first person. */
  isOwner: boolean;
  /** Global rank, when the profile is on the leaderboard. */
  rank: ShareRank | null;
}

/**
 * Share a profile. The card shown here is the profile's Open Graph image, so
 * what people preview, download and see in their X or LinkedIn feed is the
 * same arcade card.
 */
export default function ShareProfileSection({
  username,
  streak,
  profileUrl,
  isOwner,
  rank,
}: ShareProfileSectionProps) {
  const t = useTranslations("settings.share");
  const [canUseNativeShare, setCanUseNativeShare] = useState(false);
  const [showQrModal, setShowQrModal] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    setCanUseNativeShare(
      typeof navigator !== "undefined" && "share" in navigator
    );
  }, []);

  const text = buildShareText({ username, isOwner, rank, streak });
  const cardPath = `/u/${username.toLowerCase()}/opengraph-image`;

  const xShareUrl = `https://x.com/intent/tweet?text=${encodeURIComponent(text)}&url=${encodeURIComponent(shareUrl(profileUrl, "x"))}`;
  const linkedInShareUrl = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(shareUrl(profileUrl, "linkedin"))}`;

  const handleNativeShare = async () => {
    if (!navigator.share) return;
    try {
      await navigator.share({
        title: `${username} on DevTrack`,
        text,
        url: shareUrl(profileUrl, "native"),
      });
    } catch (error) {
      if ((error as DOMException).name !== "AbortError") {
        toast.error(t("failedOpenShareSheet"));
      }
    }
  };

  const downloadCard = async () => {
    setDownloading(true);
    try {
      const res = await fetch(cardPath);
      if (!res.ok) throw new Error(String(res.status));
      const href = URL.createObjectURL(await res.blob());
      const link = document.createElement("a");
      link.download = `${username}-devtrack-card.png`;
      link.href = href;
      link.click();
      URL.revokeObjectURL(href);
    } catch {
      toast.error(t("downloadCardFailed"));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <>
      <section
        id="share"
        className="nd-section pf-share"
        aria-labelledby="share-heading"
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- server-rendered PNG, already sized */}
        <img
          src={cardPath}
          alt={
            rank
              ? t("cardAltRank", {
                  username,
                  rank: rank.rank,
                  total: rank.total,
                })
              : t("cardAlt", { username })
          }
          width={1200}
          height={630}
          loading="lazy"
        />
        <div>
          <h2 id="share-heading" className="nd-h2">
            {isOwner ? t("shareYourCard") : t("shareThisProfile")}
          </h2>
          <p>{text}</p>
          <div className="nd-row">
            {canUseNativeShare && (
              <button
                type="button"
                onClick={handleNativeShare}
                aria-label={t("nativeShareAria", { username })}
                className="nd-btn"
              >
                {t("share")}
              </button>
            )}
            <a
              href={xShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("shareOnXAria", { username })}
              className="nd-line nd-chip pf-line-white"
            >
              <span aria-hidden="true">𝕏</span>
              {t("post")}
            </a>
            <a
              href={linkedInShareUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={t("shareOnLinkedInAria", { username })}
              className="nd-line nd-chip pf-line-blue"
            >
              <span aria-hidden="true">in</span>
              {t("linkedIn")}
            </a>
            <button
              type="button"
              onClick={downloadCard}
              disabled={downloading}
              className="nd-line nd-chip pf-line-gold"
            >
              <Download size={18} aria-hidden="true" />
              {downloading ? t("preparing") : t("downloadCard")}
            </button>
            <button
              type="button"
              onClick={() => setShowQrModal(true)}
              className="nd-line nd-chip pf-line-purple"
            >
              <QrCode size={18} aria-hidden="true" />
              {t("qrCode")}
            </button>
            <CopyLinkButton url={profileUrl} className="nd-line nd-chip" />
          </div>
        </div>
      </section>

      {showQrModal && (
        <ProfileQrModal
          onClose={() => setShowQrModal(false)}
          username={username}
          profileUrl={profileUrl}
        />
      )}
    </>
  );
}
