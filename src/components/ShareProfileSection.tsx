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

const BUTTON =
  "inline-flex items-center gap-2 border-2 border-[var(--border)] bg-[var(--control)] px-3 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors hover:bg-control/80 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/50";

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
      <section className="px-frame bg-[var(--card)] p-4 md:p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:gap-6">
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
            // Usually the largest thing in view, so the page's LCP: fetch it
            // straight away instead of waiting for layout to say it's visible.
            fetchPriority="high"
            className="aspect-[1200/630] w-full border-2 border-[var(--border)] bg-[#05070f] lg:w-[340px] lg:shrink-0"
          />

          <div className="min-w-0 flex-1">
            <h2 className="font-pixel text-sm uppercase tracking-[0.14em] text-[var(--card-foreground)]">
              {isOwner ? t("shareYourCard") : t("shareThisProfile")}
            </h2>
            <p className="mt-2 text-sm leading-6 text-[var(--muted-foreground)]">
              {text}
            </p>

            <div className="mt-3 flex flex-wrap gap-2">
              {canUseNativeShare && (
                <button
                  type="button"
                  onClick={handleNativeShare}
                  aria-label={t("nativeShareAria", { username })}
                  className="inline-flex items-center gap-2 border-2 border-[var(--border)] bg-[var(--accent)] px-3 py-2 text-sm font-medium text-[var(--accent-foreground)] transition-colors hover:opacity-90"
                >
                  {t("share")}
                </button>
              )}
              <a
                href={xShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("shareOnXAria", { username })}
                className={BUTTON}
              >
                <span aria-hidden="true">𝕏</span>
                <span>{t("post")}</span>
              </a>
              <a
                href={linkedInShareUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={t("shareOnLinkedInAria", { username })}
                className={BUTTON}
              >
                <span aria-hidden="true">in</span>
                <span>{t("linkedIn")}</span>
              </a>
              <button
                type="button"
                onClick={downloadCard}
                disabled={downloading}
                className={`${BUTTON} disabled:opacity-60`}
              >
                <Download size={16} aria-hidden="true" />
                <span>{downloading ? t("preparing") : t("downloadCard")}</span>
              </button>
              <button
                type="button"
                onClick={() => setShowQrModal(true)}
                className={BUTTON}
              >
                <QrCode size={16} aria-hidden="true" />
                <span>{t("qrCode")}</span>
              </button>
              <CopyLinkButton url={profileUrl} />
            </div>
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
