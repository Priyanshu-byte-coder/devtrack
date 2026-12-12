"use client";

import { useCallback, useRef, useState } from "react";
import { toPng } from "html-to-image";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import {
  Download,
  Sparkles,
  Moon,
  Sunrise,
  Clock,
  Zap,
  Users,
} from "lucide-react";
import type { PersonalityReport } from "@/lib/personality-analysis";

interface Props {
  report: PersonalityReport;
  username: string;
}

const WORKING_STYLE_ICON: Record<string, typeof Moon> = {
  "Night Owl": Moon,
  "Early Bird": Sunrise,
  "9-to-5 Developer": Clock,
};

/** Beautiful, shareable archetype card with a one-click PNG download. */
export default function PersonalityCard({ report, username }: Props) {
  const t = useTranslations("personality");
  const cardRef = useRef<HTMLDivElement>(null);
  const [downloading, setDownloading] = useState(false);

  const handleDownload = useCallback(async () => {
    if (!cardRef.current) return;
    try {
      setDownloading(true);
      const dataUrl = await toPng(cardRef.current, {
        cacheBust: true,
        pixelRatio: 2,
        style: { margin: "0" },
      });
      const link = document.createElement("a");
      link.download = `devtrack-personality-${username}.png`;
      link.href = dataUrl;
      link.click();
    } catch (err) {
      console.error("[PersonalityCard] Failed to generate image:", err);
      toast.error(t("card.downloadFailed"));
    } finally {
      setDownloading(false);
    }
  }, [username, t]);

  const WorkingStyleIcon = WORKING_STYLE_ICON[report.workingStyle] ?? Clock;

  return (
    <div className="space-y-4">
      <div
        ref={cardRef}
        className="px-frame relative overflow-hidden bg-[var(--card)] p-8 md:p-10"
      >
        <div className="relative z-10 space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 border-2 border-[var(--accent)] bg-[var(--accent-soft)] px-3 py-1 font-pixel text-xs text-[var(--accent)]">
              <Sparkles size={12} />
              {t("card.badge")}
            </span>
            <span className="break-all text-xs font-medium text-[var(--muted-foreground)]">
              devtrack.live/u/{username}
            </span>
          </div>

          <div>
            <h2 className="break-words font-pixel text-2xl leading-snug text-[var(--card-foreground)] md:text-3xl">
              {report.archetype}
            </h2>
            <p className="mt-2 text-base text-[var(--muted-foreground)]">
              {report.tagline}
            </p>
          </div>

          <p className="text-sm leading-relaxed text-card-foreground/90">
            {report.description}
          </p>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <TraitBox
              icon={WorkingStyleIcon}
              label={t("card.traits.workingStyle")}
              value={t(`enums.workingStyle.${report.workingStyle}` as any)}
            />
            <TraitBox
              icon={Zap}
              label={t("card.traits.commitPattern")}
              value={t(`enums.commitPattern.${report.commitPattern}` as any)}
            />
            <TraitBox
              icon={Users}
              label={t("card.traits.collaboration")}
              value={t(
                `enums.collaborationStyle.${report.collaborationStyle}` as any
              )}
            />
          </div>

          {report.strengths.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {report.strengths.map((s, idx) => (
                <span
                  key={`${s}-${idx}`}
                  className="border border-[var(--border)] bg-[var(--control)] px-3 py-1 text-xs font-medium text-[var(--card-foreground)]"
                >
                  {s}
                </span>
              ))}
            </div>
          )}

          {report.funFact && (
            <p className="border-2 border-[var(--border)] bg-[var(--card-muted,var(--control))] px-4 py-3 text-xs text-[var(--muted-foreground)] italic">
              {report.funFact}
            </p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={handleDownload}
        disabled={downloading}
        aria-label={t("card.downloadAria")}
        className="px-btn px-btn-sm px-btn-ghost max-w-full disabled:cursor-not-allowed disabled:opacity-60"
      >
        {downloading ? (
          <>
            <span className="h-4 w-4 shrink-0 rounded-full border-2 border-current border-t-transparent motion-safe:animate-spin" />
            {t("card.generating")}
          </>
        ) : (
          <>
            <Download size={16} />
            {t("card.downloadPng")}
          </>
        )}
      </button>
    </div>
  );
}

function TraitBox({
  icon: Icon,
  label,
  value,
}: {
  icon: typeof Moon;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 border-2 border-[var(--border)] bg-[var(--control)] px-4 py-3">
      <div className="flex items-center gap-2 text-[var(--muted-foreground)]">
        <Icon size={14} />
        <span className="font-pixel text-[10px] uppercase tracking-wide">
          {label}
        </span>
      </div>
      <div className="mt-1 break-words text-sm font-semibold text-[var(--card-foreground)]">
        {value}
      </div>
    </div>
  );
}
