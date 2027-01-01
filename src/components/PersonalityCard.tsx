"use client";

import { useCallback, useRef, useState } from "react";
import { toPng } from "html-to-image";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { Download, Moon, Sunrise, Clock, Zap, Users } from "lucide-react";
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

/** The archetype card, with a button that saves it as a PNG. */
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

  const traits = [
    {
      icon: WorkingStyleIcon,
      label: t("card.traits.workingStyle"),
      value: t(`enums.workingStyle.${report.workingStyle}` as any),
      tone: "var(--c-purple)",
    },
    {
      icon: Zap,
      label: t("card.traits.commitPattern"),
      value: t(`enums.commitPattern.${report.commitPattern}` as any),
      tone: "var(--c-gold)",
    },
    {
      icon: Users,
      label: t("card.traits.collaboration"),
      value: t(`enums.collaborationStyle.${report.collaborationStyle}` as any),
      tone: "var(--c-cyan)",
    },
  ];

  return (
    <div className="min-w-0">
      <div ref={cardRef} className="mind-card">
        <div className="mind-card__top">
          <p>
            <span>{t("card.badge")}</span>
            <span>devtrack.live/u/{username}</span>
          </p>
          <h2>{report.archetype}</h2>
          <p>{report.tagline}</p>
        </div>
        <div className="mind-card__body">
          <p>{report.description}</p>
          <dl>
            {traits.map(({ icon: Icon, label, value, tone }) => (
              <div key={label} style={{ ["--tone" as string]: tone }}>
                <dt>{label}</dt>
                <dd>
                  <Icon aria-hidden="true" />
                  {value}
                </dd>
              </div>
            ))}
          </dl>
          {report.strengths.length > 0 && (
            <ul>
              {report.strengths.map((s, idx) => (
                <li key={`${s}-${idx}`}>{s}</li>
              ))}
            </ul>
          )}
          {report.funFact && (
            <p className="mind-card__fact">{report.funFact}</p>
          )}
        </div>
      </div>

      <button
        type="button"
        onClick={handleDownload}
        disabled={downloading}
        aria-label={t("card.downloadAria")}
        className="nd-btn mt-6"
      >
        <Download aria-hidden="true" className="h-5 w-5" />
        {downloading ? t("card.generating") : t("card.downloadPng")}
      </button>
    </div>
  );
}
