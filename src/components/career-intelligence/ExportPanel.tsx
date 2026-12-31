"use client";

import React, { useState } from "react";
import { Braces, FileCode, FileDown } from "lucide-react";
import { toast } from "sonner";
import { useTranslations } from "next-intl";
import { CopyFeedback } from "@/components/ui/copy-feedback";
import { useCopyToClipboard } from "@/hooks/useCopyToClipboard";
import type { ResumeContent, ExportFormat } from "@/types/cv-types";
import { contactItems } from "@/lib/cv/cv-export";

interface ExportPanelProps {
  content: ResumeContent;
  onExport: (format: ExportFormat) => Promise<void>;
  disabled?: boolean;
}

export function resumeAsText(
  content: ResumeContent,
  t: (key: string) => string
): string {
  const name = content.profile?.name || content.profile?.login || "";
  const contact = contactItems(content.profile)
    .map((c) => c.label)
    .join(" | ");
  const sections = [
    [name, content.role, contact].filter(Boolean).join("\n"),
    `${t("export.summaryHeading")}\n${content.professionalSummary}`,
    content.skills.length
      ? `${t("export.skillsHeading")}\n${content.skills.map((c) => `${c.category}: ${c.skills.join(", ")}`).join("\n")}`
      : "",
    content.bulletPoints.length
      ? `${t("export.contributionsHeading")}\n${content.bulletPoints.map((bp) => `- ${bp.text}`).join("\n")}`
      : "",
    content.projectDescriptions.length
      ? `${t("export.projectsHeading")}\n${content.projectDescriptions
          .map((p) =>
            [
              `${p.name}${p.technologies.length ? ` (${p.technologies.join(", ")})` : ""}`,
              p.description,
              ...p.highlights.map((h) => `- ${h}`),
            ]
              .filter(Boolean)
              .join("\n")
          )
          .join("\n\n")}`
      : "",
  ];
  return sections.filter(Boolean).join("\n\n");
}

export default function ExportPanel({
  content,
  onExport,
  disabled = false,
}: ExportPanelProps) {
  const t = useTranslations("careerIntelligence");
  const hq = useTranslations("hq");
  const [exportingFormat, setExportingFormat] = useState<ExportFormat | null>(
    null
  );
  const { copy, isCopied } = useCopyToClipboard();

  const handleExport = async (format: ExportFormat) => {
    setExportingFormat(format);
    try {
      await onExport(format);
    } finally {
      setExportingFormat(null);
    }
  };

  const copyToClipboard = async () => {
    if (!(await copy(resumeAsText(content, t)))) {
      toast.error(t("errors.copyFailed"));
    }
  };

  const busy = disabled || exportingFormat !== null;

  return (
    <div className="cv-export">
      <button
        type="button"
        className="nd-btn"
        onClick={() => handleExport("pdf")}
        disabled={busy}
      >
        <FileDown aria-hidden="true" className="h-5 w-5" />
        {exportingFormat === "pdf"
          ? t("export.preparingPdf")
          : t("export.downloadPdf")}
      </button>
      <button
        type="button"
        className="nd-line nd-chip"
        onClick={() => handleExport("markdown")}
        disabled={busy}
      >
        <FileCode aria-hidden="true" className="h-5 w-5" />
        {t("export.markdown")}
      </button>
      <button
        type="button"
        className="nd-line nd-chip"
        onClick={() => handleExport("json")}
        disabled={busy}
      >
        <Braces aria-hidden="true" className="h-5 w-5" />
        {t("export.json")}
      </button>
      <button
        type="button"
        className="nd-line nd-chip"
        onClick={copyToClipboard}
      >
        <CopyFeedback
          copied={isCopied()}
          copiedLabel={hq("copied")}
          copiedClassName=""
          iconClassName="h-5 w-5"
          label={t("export.copyAsText")}
        />
      </button>
      <p>{t("export.note")}</p>
    </div>
  );
}
