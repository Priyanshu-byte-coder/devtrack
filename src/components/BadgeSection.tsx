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

/**
 * Badge section component for embedding badges in README
 */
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

  const [board, setBoard] = useState<"all" | "month" | "week">("all");
  const rankQuery = `user=${encodedUsername}${board === "all" ? "" : `&board=${board}`}`;
  const rankBadgePreviewUrl = `/api/badge/rank?${rankQuery}`;
  const rankBadgeUrl = baseUrl
    ? `${baseUrl}${rankBadgePreviewUrl}`
    : rankBadgePreviewUrl;
  const rankMarkdown = linked(t("rankBadgeAlt"), rankBadgeUrl, "rank-badge");

  const streakMarkdown = linked(
    t("streakBadgeAlt"),
    streakBadgeUrl,
    "streak-badge"
  );
  const commitsMarkdown = linked(
    t("commitsBadgeAlt"),
    commitsBadgeUrl,
    "commits-badge"
  );
  const openSourceMarkdown = linked(
    t("openSourceBadgeAlt"),
    openSourceBadgeUrl,
    "opensource-badge"
  );
  const hallOfFameUrl = baseUrl
    ? `${baseUrl}/api/badge/hall-of-fame?user=${encodedUsername}`
    : `/api/badge/hall-of-fame?user=${encodedUsername}`;
  const hallOfFameMarkdown = linked(
    t("hallOfFameBadgeAlt"),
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

  return (
    <>
      <div
        id="readme-badges"
        className="scroll-mt-24 px-frame bg-[var(--card)] p-6"
      >
        <h2 className="mb-4 font-pixel text-sm uppercase tracking-[0.12em] text-[var(--card-foreground)]">
          {t("title")}
        </h2>
        <p className="mb-4 text-sm text-[var(--muted-foreground)]">
          {t("description")}
        </p>
        <Link
          href="/guides/github-stats-readme"
          className="mb-4 inline-block text-sm text-[var(--accent)] underline underline-offset-4"
        >
          {commonT("addBadgesToReadme")}
        </Link>

        <div className="space-y-4">
          {/* {t("rankBadgeTitle")}: the headline one */}
          <div>
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-medium text-[var(--card-foreground)]">
                {t("rankBadgeTitle")}
              </h3>
              <div
                role="group"
                aria-label={t("boardGroupLabel")}
                className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--control)] p-0.5 text-xs"
              >
                {(
                  [
                    ["all", t("global")],
                    ["month", t("season")],
                    ["week", t("thisWeek")],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={board === value}
                    onClick={() => setBoard(value)}
                    className={`rounded-md px-2.5 py-1 font-medium transition-colors ${
                      board === value
                        ? "bg-[var(--card)] text-[var(--card-foreground)] shadow-sm"
                        : "text-[var(--muted-foreground)] hover:text-[var(--card-foreground)]"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div className="mb-2 overflow-x-auto">
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
              <img
                src={rankBadgePreviewUrl}
                alt={t("rankBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
            </div>
            <CopyableCodeBlock code={rankMarkdown} onCopySuccess={showToast} />
          </div>

          {/* {t("streakBadgeTitle")} */}
          <div>
            <h3 className="mb-2 font-medium text-[var(--card-foreground)] text-sm">
              {t("streakBadgeTitle")}
            </h3>
            <div className="mb-2 overflow-x-auto">
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
              <img
                src={streakBadgePreviewUrl}
                alt={t("streakBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
            </div>
            <CopyableCodeBlock
              code={streakMarkdown}
              onCopySuccess={showToast}
            />
          </div>

          {/* {t("commitsBadgeTitle")} */}
          <div>
            <h3 className="mb-2 font-medium text-[var(--card-foreground)] text-sm">
              {t("commitsBadgeTitle")}
            </h3>
            <div className="mb-2 overflow-x-auto">
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
              <img
                src={commitsBadgePreviewUrl}
                alt={t("commitsBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
            </div>
            <CopyableCodeBlock
              code={commitsMarkdown}
              onCopySuccess={showToast}
            />
          </div>

          {/* Open source badge */}
          <div>
            <h3 className="mb-2 font-medium text-[var(--card-foreground)] text-sm">
              {t("openSourceBadgeTitle")}
            </h3>
            <div className="mb-2 overflow-x-auto">
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
              <img
                src={openSourceBadgePreviewUrl}
                alt={t("openSourceBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
            </div>
            <CopyableCodeBlock
              code={openSourceMarkdown}
              onCopySuccess={showToast}
            />
          </div>

          {/* Combined */}
          <div>
            <h3 className="mb-2 font-medium text-[var(--card-foreground)] text-sm">
              {commonT("allBadges")}
            </h3>
            <div className="mb-2 flex flex-wrap gap-2">
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
              <img
                src={rankBadgePreviewUrl}
                alt={t("rankBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
              <img
                src={streakBadgePreviewUrl}
                alt={t("streakBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG, its size depends on the content */}
              <img
                src={commitsBadgePreviewUrl}
                alt={t("commitsBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
              {/* eslint-disable-next-line @next/next/no-img-element -- live SVG card from our own API */}
              <img
                src={hallOfFameUrl}
                alt={t("hallOfFameBadgeAlt")}
                height={64}
                className="h-16 w-auto max-w-none"
              />
            </div>
            <CopyableCodeBlock
              code={combinedMarkdown}
              onCopySuccess={showToast}
              label={commonT("copyAll")}
            />
          </div>
        </div>

        <div className="mt-4 p-3 rounded-lg bg-accent/10 border border-accent/20">
          <p className="text-xs text-[var(--card-foreground)]">
            <span className="font-semibold">{t("tipLabel")}</span> {t("tipText")}
          </p>
        </div>
      </div>

      <Toast visible={toastVisible} message={t("copiedToast")} />
    </>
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
        className={`max-w-md rounded-full bg-[var(--foreground)] text-[var(--background)] px-4 py-2 text-sm shadow-lg shadow-black/10 transition-[opacity,transform] duration-200 ease-out ${
          visible ? "opacity-100 translate-y-0" : "opacity-0 translate-y-2"
        }`}
      >
        {message}
      </div>
    </div>
  );
}

/**
 * Copyable code block component
 */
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
    <div className="flex items-center justify-between bg-[var(--control)] p-3 border border-[var(--border)]">
      <code className="flex-1 text-xs text-[var(--card-foreground)] overflow-auto scrollbar-thin">
        {code}
      </code>
      <button
        type="button"
        onClick={handleCopy}
        className="ml-2 shrink-0 px-2 py-1 text-xs font-medium rounded bg-[var(--accent)] text-[var(--accent-foreground)] hover:opacity-90 transition-opacity"
      >
        <CopyFeedback
          copied={isCopied()}
          label={label ?? t("copyLabel")}
          iconClassName="h-3 w-3"
          copiedClassName=""
          className="gap-1"
        />
      </button>
    </div>
  );
}
