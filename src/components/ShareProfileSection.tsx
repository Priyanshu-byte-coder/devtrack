"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import dynamic from "next/dynamic";
import { useTranslations } from "next-intl";
import { Download, QrCode } from "lucide-react";
import { toast } from "sonner";
import CopyLinkButton from "@/components/CopyLinkButton";
import Link from "@/components/Link";
import type { StudioCard } from "@/components/profile/CardStudio";
import ShareLinks from "@/components/profile/ShareLinks";
import { downloadImage } from "@/lib/download-image";
import {
  buildShareText,
  shareUrl,
  type ShareRank,
} from "@/lib/gamification/share-text";
import "@/components/profile/studio.css";

const Waiting = () => (
  <div className="cs-wait">
    <div className="dash-wait h-72" />
  </div>
);
// Each is fetched when it is first shown, so visitors don't pay for the studio
// and nobody pays for the QR code library until they ask for a code.
const CardStudio = dynamic(() => import("@/components/profile/CardStudio"), {
  ssr: false,
  loading: Waiting,
});
const BadgeSection = dynamic(() => import("@/components/BadgeSection"), {
  ssr: false,
  loading: Waiting,
});
const HallOfFameShare = dynamic(
  () => import("@/components/profile/HallOfFameShare"),
  { ssr: false }
);
const ProfileQrModal = dynamic(
  () => import("@/components/ProfileQrModal").then((m) => m.ProfileQrModal),
  { ssr: false }
);
const ProfileQrCode = dynamic(
  () => import("@/components/ProfileQrModal").then((m) => m.ProfileQrCode),
  { ssr: false, loading: Waiting }
);

interface ShareProfileSectionProps {
  username: string;
  streak: number;
  profileUrl: string;
  /** The viewer owns this profile, so the post is written in first person. */
  isOwner: boolean;
  /** Global rank, when the profile is on the leaderboard. */
  rank: ShareRank | null;
  /** The owner's card, to make their own version of. */
  studio?: StudioCard | null;
}

/** Share a profile: owners make their own card, visitors get the standard one. */
export default function ShareProfileSection({
  studio,
  ...props
}: ShareProfileSectionProps) {
  const shareText = buildShareText(props);
  return props.isOwner && studio ? (
    <OwnerShare
      studio={studio}
      username={props.username}
      profileUrl={props.profileUrl}
      shareText={shareText}
    />
  ) : (
    <VisitorShare {...props} shareText={shareText} />
  );
}

const TABS = ["card", "readme", "qr"] as const;
type Tab = (typeof TABS)[number];
const README_HASH = "#readme-badges";

function OwnerShare({
  studio,
  username,
  profileUrl,
  shareText,
}: {
  studio: StudioCard;
  username: string;
  profileUrl: string;
  shareText: string;
}) {
  const t = useTranslations("shareStudio");
  const section = useRef<HTMLElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const [tab, setTab] = useState<Tab>("card");
  const [near, setNear] = useState(false);

  // Load what the open tab needs just before it scrolls into view.
  useEffect(() => {
    const observer = new IntersectionObserver(
      ([entry]) => entry.isIntersecting && setNear(true),
      { rootMargin: "600px" }
    );
    observer.observe(section.current!);
    return () => observer.disconnect();
  }, []);

  // Links to #readme-badges open that tab, on this page and from others.
  useEffect(() => {
    const open = () => {
      if (window.location.hash !== README_HASH) return;
      setTab("readme");
      setNear(true);
      section.current?.scrollIntoView();
    };
    open();
    window.addEventListener("hashchange", open);
    return () => window.removeEventListener("hashchange", open);
  }, []);

  const show = (next: Tab) => {
    setTab(next);
    // Leaving the tab leaves its address, so the link to it works again.
    if (window.location.hash === README_HASH)
      history.replaceState(
        history.state,
        "",
        window.location.pathname + window.location.search
      );
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const at = (TABS.indexOf(tab) + step + TABS.length) % TABS.length;
    show(TABS[at]);
    tabs.current?.querySelectorAll<HTMLElement>("[role=tab]")[at].focus();
  };

  return (
    <section
      id="share"
      ref={section}
      className="nd-section"
      aria-labelledby="share-heading"
    >
      {/* A real target, so the link scrolls here again when the address
          already ends in it and no hashchange fires. */}
      <div id={README_HASH.slice(1)} className="pf-title">
        <h2 id="share-heading" className="nd-h2">
          {t("title")}
        </h2>
        <div
          ref={tabs}
          role="tablist"
          aria-labelledby="share-heading"
          onKeyDown={onKeyDown}
          className="cs-tabs"
        >
          {TABS.map((name) => (
            <button
              key={name}
              type="button"
              role="tab"
              id={`share-tab-${name}`}
              aria-selected={tab === name}
              aria-controls="share-panel"
              tabIndex={tab === name ? 0 : -1}
              onClick={() => show(name)}
              className="nd-line nd-chip"
            >
              {t(`tabs.${name}`)}
            </button>
          ))}
        </div>
      </div>

      <div
        role="tabpanel"
        id="share-panel"
        aria-labelledby={`share-tab-${tab}`}
      >
        {!near ? (
          <Waiting />
        ) : tab === "card" ? (
          <CardStudio
            // A rank that arrives while the page is open brings new choices.
            key={studio.card.state}
            studio={studio}
            username={username}
            profileUrl={profileUrl}
            shareText={shareText}
            onOpenQr={() => {
              show("qr");
              section.current?.scrollIntoView();
            }}
          />
        ) : tab === "readme" ? (
          <>
            <BadgeSection username={username} />
            <HallOfFameShare login={username} />
          </>
        ) : (
          <div className="cs-qr">
            <ProfileQrCode username={username} profileUrl={profileUrl} />
            <CopyLinkButton
              url={shareUrl(profileUrl, "copy")}
              className="nd-line nd-chip"
            />
          </div>
        )}
      </div>
    </section>
  );
}

function VisitorShare({
  username,
  profileUrl,
  isOwner,
  rank,
  shareText,
}: ShareProfileSectionProps & { shareText: string }) {
  const t = useTranslations("settings.share");
  const tStudio = useTranslations("shareStudio");
  const [showQrModal, setShowQrModal] = useState(false);
  const [downloading, setDownloading] = useState(false);
  // The profile's link preview image, so what people see here is what shows
  // in their X or LinkedIn feed.
  const cardPath = `/u/${username.toLowerCase()}/opengraph-image`;

  const downloadCard = async () => {
    setDownloading(true);
    try {
      await downloadImage(cardPath, `${username}-devtrack-card.png`);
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
          <p>{shareText}</p>
          <div className="nd-row">
            <ShareLinks
              username={username}
              text={shareText}
              url={profileUrl}
              main
            />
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
            <CopyLinkButton
              url={shareUrl(profileUrl, "copy")}
              className="nd-line nd-chip"
            />
          </div>
          <Link
            href="/claim"
            rel="nofollow"
            prefetch={false}
            className="nd-btn nd-btn-alt cs-own"
          >
            {tStudio("makeYourOwn")}
          </Link>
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
