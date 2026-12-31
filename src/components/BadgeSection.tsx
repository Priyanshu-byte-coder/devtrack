"use client";

import React, { useState, useEffect, useRef } from "react";
import { toast } from "sonner";
import Choice from "@/components/profile/Choice";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import Link from "@/components/Link";
import { useTranslations } from "next-intl";

type Board = "all" | "month" | "week";

interface BadgeSectionProps {
  username: string;
}

/** Every README badge with the markdown to paste. */
export default function BadgeSection({ username }: BadgeSectionProps) {
  const commonT = useTranslations("common");
  const t = useTranslations("dashboardHomeWidgets.badges");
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

  const [board, setBoard] = useState<Board>("all");
  const boards = [
    { value: "all", label: t("global") },
    { value: "month", label: t("season") },
    { value: "week", label: t("thisWeek") },
  ] as const;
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
      title: t("streakBadgeTitle"),
      src: streakBadgePreviewUrl,
      alt: t("streakBadgeAlt"),
      code: streakMarkdown,
    },
    {
      title: t("commitsBadgeTitle"),
      src: commitsBadgePreviewUrl,
      alt: t("commitsBadgeAlt"),
      code: commitsMarkdown,
    },
    {
      title: t("openSourceBadgeTitle"),
      src: openSourceBadgePreviewUrl,
      alt: t("openSourceBadgeAlt"),
      code: openSourceMarkdown,
    },
  ];

  return (
    <>
      <div className="pf-badges">
        <h2 className="nd-h2">{t("title")}</h2>
        <p>{t("description")}</p>
        <Link href="/guides/github-stats-readme" className="nd-link">
          {commonT("addBadgesToReadme")}
        </Link>

        <div>
          <h3 className="nd-h3">{t("rankBadgeTitle")}</h3>
          <Choice
            name={t("boardGroupLabel")}
            options={boards}
            value={board}
            onChange={setBoard}
          />
          <BadgeImage
            src={rankBadgePreviewUrl}
            alt={t("rankBadgeAlt")}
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
          <h3 className="nd-h3">{commonT("allBadges")}</h3>
          <div className="nd-row">
            <BadgeImage src={rankBadgePreviewUrl} alt={t("rankBadgeAlt")} />
            <BadgeImage src={streakBadgePreviewUrl} alt={t("streakBadgeAlt")} />
            <BadgeImage src={commitsBadgePreviewUrl} alt={t("commitsBadgeAlt")} />
            <BadgeImage src={hallOfFameUrl} alt={t("hallOfFameBadgeAlt")} />
          </div>
          <CopyableCodeBlock
            code={combinedMarkdown}
            onCopySuccess={showToast}
            label={commonT("copyAll")}
          />
        </div>

        <p>
          <span className="font-semibold">{t("tipLabel")}</span> {t("tipText")}
        </p>
      </div>

      <Toast visible={toastVisible} message={t("copiedToast")} />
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

function Toast({ visible, message }: { visible: boolean; message: string }) {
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
        {message}
      </div>
    </div>
  );
}

function CopyableCodeBlock({
  code,
  onCopySuccess,
  label,
}: {
  code: string;
  onCopySuccess?: () => void;
  label?: string;
}) {
  const t = useTranslations("dashboardHomeWidgets.badges");
  const { copy, isCopied } = useCopyToClipboard();

  const handleCopy = async () => {
    if (await copy(code)) {
      onCopySuccess?.();
    } else {
      toast.error(t("copyFailed"));
    }
  };

  return (
    <div className="pf-code">
      <code>{code}</code>
      <button type="button" onClick={handleCopy} className="nd-line nd-chip">
        <CopyFeedback copied={isCopied()} label={label ?? t("copyLabel")} copiedClassName="" />
      </button>
    </div>
  );
}
