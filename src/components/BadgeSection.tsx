"use client";

import React, { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import Link from "@/components/Link";
import { useTranslations } from "next-intl";

interface BadgeSectionProps {
  username: string;
}

/** Owner-only: every README badge with the markdown to paste. */
export default function BadgeSection({ username }: BadgeSectionProps) {
  const t = useTranslations("common");
  // Relative URLs for preview images — always correct regardless of env vars
  const encodedUsername = encodeURIComponent(username);
  const streakBadgePreviewUrl = `/api/badge/streak-shield?user=${encodedUsername}`;
  const commitsBadgePreviewUrl = `/api/badge/commits?user=${encodedUsername}`;
  const openSourceBadgePreviewUrl = `/api/badge/opensource?user=${encodedUsername}`;

  // Absolute URLs for copy markdown — resolved on client only to avoid hydration mismatch
  const [baseUrl, setBaseUrl] = useState("");

  useEffect(() => {
    setBaseUrl(window.location.origin);
  }, []);

  const streakBadgeUrl = baseUrl
    ? `${baseUrl}/api/badge/streak-shield?user=${encodedUsername}`
    : streakBadgePreviewUrl;
  const commitsBadgeUrl = baseUrl
    ? `${baseUrl}/api/badge/commits?user=${encodedUsername}`
    : commitsBadgePreviewUrl;
  const openSourceBadgeUrl = baseUrl
    ? `${baseUrl}${openSourceBadgePreviewUrl}`
    : openSourceBadgePreviewUrl;

  // Every badge links back to the profile; a bare image in a README sends
  // nobody anywhere. UTM tags show which badge brought people in.
  const profileLink = (badge: string) =>
    `${baseUrl || ""}/u/${encodedUsername.toLowerCase()}?utm_source=github&utm_medium=readme&utm_campaign=${badge}`;
  const linked = (alt: string, image: string, badge: string) =>
    `[![${alt}](${image})](${profileLink(badge)})`;

  const [board, setBoard] = useState<"all" | "month" | "week">("all");
  const rankQuery = `user=${encodedUsername}${board === "all" ? "" : `&board=${board}`}`;
  const rankBadgePreviewUrl = `/api/badge/rank?${rankQuery}`;
  const rankBadgeUrl = baseUrl
    ? `${baseUrl}${rankBadgePreviewUrl}`
    : rankBadgePreviewUrl;
  const rankMarkdown = linked("DevTrack rank", rankBadgeUrl, "rank-badge");

  const streakMarkdown = linked(
    "DevTrack Streak",
    streakBadgeUrl,
    "streak-badge"
  );
  const commitsMarkdown = linked(
    "DevTrack Commits",
    commitsBadgeUrl,
    "commits-badge"
  );
  const openSourceMarkdown = linked(
    "DevTrack Open Source",
    openSourceBadgeUrl,
    "opensource-badge"
  );
  const hallOfFameUrl = baseUrl
    ? `${baseUrl}/api/badge/hall-of-fame?user=${encodedUsername}`
    : `/api/badge/hall-of-fame?user=${encodedUsername}`;
  const hallOfFameMarkdown = linked(
    "DevTrack Hall of Fame",
    hallOfFameUrl,
    "hall-of-fame"
  );
  const combinedMarkdown = [
    rankMarkdown,
    streakMarkdown,
    commitsMarkdown,
    hallOfFameMarkdown,
  ].join("\n");
  const [toastVisible, setToastVisible] = useState(false);
  const toastTimerRef = useRef<number | null>(null);

  const showToast = () => {
    setToastVisible(true);

    if (toastTimerRef.current) {
      window.clearTimeout(toastTimerRef.current);
    }

    toastTimerRef.current = window.setTimeout(() => {
      setToastVisible(false);
      toastTimerRef.current = null;
    }, 2000);
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const badges = [
    {
      title: "Streak Badge",
      src: streakBadgePreviewUrl,
      alt: "DevTrack Streak",
      code: streakMarkdown,
    },
    {
      title: "Commits Badge",
      src: commitsBadgePreviewUrl,
      alt: "DevTrack Commits",
      code: commitsMarkdown,
    },
    {
      title: "Open Source Badge",
      src: openSourceBadgePreviewUrl,
      alt: "DevTrack Open Source",
      code: openSourceMarkdown,
    },
  ];

  return (
    <>
      <section
        id="readme-badges"
        className="nd-section pf-badges"
        aria-labelledby="badges-heading"
      >
        <div className="pf-title">
          <h2 id="badges-heading" className="nd-h2">
            Show it off on GitHub
          </h2>
          <Link href="/guides/github-stats-readme" className="nd-link">
            {t("addBadgesToReadme")}
          </Link>
        </div>

        <div>
          <h3 className="nd-h3">Rank badge</h3>
          <div
            role="group"
            aria-label="Which board the badge shows"
            className="pf-choice"
          >
            {(
              [
                ["all", "Global"],
                ["month", "Season"],
                ["week", "This week"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={board === value}
                onClick={() => setBoard(value)}
                className="nd-line nd-chip"
              >
                {label}
              </button>
            ))}
          </div>
          <BadgeImage
            src={rankBadgePreviewUrl}
            alt="Your DevTrack rank badge"
          />
          <CopyableCodeBlock code={rankMarkdown} onCopySuccess={showToast} />
        </div>

        {badges.map((badge) => (
          <div key={badge.title}>
            <h3 className="nd-h3">{badge.title}</h3>
            <BadgeImage src={badge.src} alt={badge.alt} />
            <CopyableCodeBlock code={badge.code} onCopySuccess={showToast} />
          </div>
        ))}

        <div>
          <h3 className="nd-h3">{t("allBadges")}</h3>
          <div className="nd-row">
            <BadgeImage src={rankBadgePreviewUrl} alt="DevTrack rank" />
            <BadgeImage src={streakBadgePreviewUrl} alt="DevTrack Streak" />
            <BadgeImage src={commitsBadgePreviewUrl} alt="DevTrack Commits" />
            <BadgeImage src={hallOfFameUrl} alt="DevTrack Hall of Fame" />
          </div>
          <CopyableCodeBlock
            code={combinedMarkdown}
            onCopySuccess={showToast}
            label={t("copyAll")}
          />
        </div>

        <p>
          Badges show public data only, refresh within an hour and link back to
          this profile.
        </p>
      </section>

      <Toast visible={toastVisible} />
    </>
  );
}

function BadgeImage({ src, alt }: { src: string; alt: string }) {
  return (
    <div className="pf-badges__image">
      {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
      <img src={src} alt={alt} height={64} loading="lazy" />
    </div>
  );
}

function Toast({ visible }: { visible: boolean }) {
  return (
    <div
      aria-live="polite"
      role="status"
      className="pointer-events-none fixed inset-x-0 bottom-6 flex justify-center px-4 z-50"
    >
      <div
        className={`bg-[var(--foreground)] px-5 py-3 text-base font-semibold text-[var(--background)] transition-[opacity,transform] duration-200 ${
          visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"
        }`}
      >
        Badge markdown copied to clipboard
      </div>
    </div>
  );
}

function CopyableCodeBlock({
  code,
  onCopySuccess,
  label = "Copy",
}: {
  code: string;
  onCopySuccess?: () => void;
  label?: string;
}) {
  const { copy, isCopied } = useCopyToClipboard();

  const handleCopy = async () => {
    if (await copy(code)) {
      onCopySuccess?.();
    } else {
      toast.error("Failed to copy badge markdown.");
    }
  };

  return (
    <div className="pf-code">
      <code>{code}</code>
      <button type="button" onClick={handleCopy} className="nd-line nd-chip">
        <CopyFeedback copied={isCopied()} label={label} copiedClassName="" />
      </button>
    </div>
  );
}
