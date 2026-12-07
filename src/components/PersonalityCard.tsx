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
  const [downloadingPdf, setDownloadingPdf] = useState(false);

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

  const handleDownloadPdf = useCallback(async () => {
    if (!cardRef.current) return;
    try {
      setDownloadingPdf(true);
      exportElementsToPDF([cardRef.current], {
        pageSize: "A4 portrait",
        margin: "10mm",
        documentTitle: `devtrack-personality-${username}.pdf`,
      });
    } catch (err) {
      console.error("[PersonalityCard] Failed to generate pdf:", err);
      toast.error(t("card.downloadFailed"));
    } finally {
      setDownloadingPdf(false);
    }
  }, [username, t]);

  const WorkingStyleIcon = WORKING_STYLE_ICON[report.workingStyle] ?? Clock;

  return (
    <div className="space-y-4">
      <div
        ref={cardRef}
        className="px-frame relative overflow-hidden bg-[var(--card)] p-8 md:p-10"
      >
        <div className="absolute inset-0 bg-gradient-to-br from-accent/10 via-transparent to-transparent pointer-events-none" />

        <div className="relative z-10 space-y-6">
          <div className="flex items-center justify-between">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent/10 px-3 py-1 text-xs font-semibold text-[var(--accent)]">
              <Sparkles size={12} />
              {t("card.badge")}
            </span>
            <span className="text-xs font-medium text-[var(--muted-foreground)]">
              devtrack.live/u/{username}
            </span>
          </div>

          <div>
            <h2 className="text-3xl md:text-4xl font-extrabold tracking-tight text-[var(--card-foreground)]">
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
                  className="rounded-full bg-[var(--control)] px-3 py-1 text-xs font-medium text-[var(--card-foreground)]"
                >
                  {s}
                </span>
              ))}
            </div>
          )}

          {report.funFact && (
            <p className="rounded-xl border border-[var(--border)] bg-[var(--card-muted,var(--control))] px-4 py-3 text-xs text-[var(--muted-foreground)] italic">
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
        className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] hover:bg-[var(--control)] transition-colors disabled:cursor-not-allowed disabled:opacity-60"
      >
        {downloading ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {t("card.generating")}
          </>
        ) : (
          <>
            <Download size={16} />
            {t("card.downloadPng")}
          </>
        )}
      </button>
      &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;
      <button
        type="button"
        onClick={handleDownloadPdf}
        disabled={downloadingPdf}
        aria-label={t("card.downloadAriaPdf")}
        className="inline-flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--card)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] hover:bg-[var(--control)] transition-colors disabled:cursor-not-allowed disabled:opacity-60"
      >
        {downloadingPdf ? (
          <>
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent" />
            {t("card.generating")}
          </>
        ) : (
          <>
            <Download size={16} />
            {t("card.downloadPdf")}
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
    <div className="rounded-xl border border-[var(--border)] bg-control/40 px-4 py-3">
      <div className="flex items-center gap-2 text-[var(--muted-foreground)]">
        <Icon size={14} />
        <span className="text-[11px] font-medium uppercase tracking-wide">
          {label}
        </span>
      </div>
      <div className="mt-1 text-sm font-semibold text-[var(--card-foreground)]">
        {value}
      </div>
    </div>
  );
}

export interface ExportPDFOptions {
  /** CSS @page size value (e.g., 'A4 portrait', 'A4 landscape', 'letter') */
  pageSize?: string;
  /** CSS @page margin value (e.g., '10mm', '0.5in', '0') */
  margin?: string;
  /** Default filename suggested in the browser's Save as PDF dialog */
  documentTitle?: string;
  /** Optional extra CSS rules to inject exclusively for this print job */
  customStyles?: string;
}

/**
 * Reconstructs the target element wrapped inside its exact ancestor chain
 * (excluding sibling elements) so all inherited and nested CSS selectors still apply.
 */
function cloneWithAncestorHierarchy(element: HTMLElement): string {
  let currentNode: HTMLElement = element.cloneNode(true) as HTMLElement;
  let parent: HTMLElement | null = element.parentElement;

  while (
    parent &&
    parent !== document.body &&
    parent !== document.documentElement
  ) {
    const parentShell = parent.cloneNode(false) as HTMLElement;

    parentShell.style.margin = "0";
    parentShell.style.padding = "0";
    parentShell.style.width = "auto";
    parentShell.style.height = "auto";
    parentShell.style.minHeight = "0";
    parentShell.style.maxHeight = "none";
    parentShell.style.position = "static";
    parentShell.style.transform = "none";
    parentShell.style.overflow = "visible";

    parentShell.appendChild(currentNode);
    currentNode = parentShell;
    parent = parent.parentElement;
  }

  return currentNode.outerHTML;
}

/**
 * Collects all <link> stylesheets, <style> tags, and runtime CSSOM rules.
 */
function collectDocumentStyles(): string {
  const styleChunks: string[] = [];

  document
    .querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
    .forEach((link) => {
      styleChunks.push(link.outerHTML);
    });

  Array.from(document.styleSheets).forEach((sheet) => {
    try {
      if (sheet.href) return;
      const rules = Array.from(sheet.cssRules || [])
        .map((rule) => rule.cssText)
        .join("\n");
      if (rules) {
        styleChunks.push(`<style>${rules}</style>`);
      }
    } catch {
      if (sheet.ownerNode instanceof HTMLStyleElement) {
        styleChunks.push(sheet.ownerNode.outerHTML);
      }
    }
  });

  return styleChunks.join("\n");
}

/**
 * Copies attributes (class, style, data-theme, etc.) from an element onto a target element.
 */
function copyAttributes(source: Element, target: Element): void {
  Array.from(source.attributes).forEach((attr) => {
    target.setAttribute(attr.name, attr.value);
  });
}

/**
 * Explicitly waits for every <link rel="stylesheet"> in the iframe to finish
 * downloading and attaching its CSSStyleSheet object (with a safety timeout).
 */
async function waitForStylesheets(
  doc: Document,
  timeoutMs = 4000
): Promise<void> {
  const links = Array.from(
    doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')
  );

  await Promise.all(
    links.map((link) => {
      // Already parsed and attached
      if (link.sheet) return Promise.resolve();

      return new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        const done = () => {
          clearTimeout(timer);
          resolve();
        };

        link.addEventListener("load", done, { once: true });
        link.addEventListener("error", done, { once: true });
      });
    })
  );
}

/**
 * Asynchronously prints specific DOM elements as a selectable PDF (1 centered element per page)
 * with guaranteed stylesheet, font, image, and paint readiness.
 */
export async function exportElementsToPDF(
  elements: Array<HTMLElement | null | undefined>,
  options: ExportPDFOptions = {}
): Promise<void> {
  const {
    pageSize = "A4 portrait",
    margin = "10mm",
    documentTitle = "Document",
    customStyles = "",
  } = options;

  const validElements = elements.filter(
    (el): el is HTMLElement => el !== null && el !== undefined
  );

  if (validElements.length === 0) {
    console.warn("exportElementsToPDF: No valid HTML elements were provided.");
    return;
  }

  // 1. Create a hidden iframe (use visibility: hidden instead of 0x0 size so browsers compute layout properly)
  const iframe: HTMLIFrameElement = document.createElement("iframe");
  iframe.style.position = "fixed";
  iframe.style.left = "-9999px";
  iframe.style.top = "0";
  iframe.style.width = "210mm";
  iframe.style.height = "297mm";
  iframe.style.visibility = "hidden";
  iframe.style.border = "0";
  document.body.appendChild(iframe);

  const cleanup = (): void => {
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
  };

  try {
    const iframeWindow: Window | null = iframe.contentWindow;
    const doc: Document | undefined = iframeWindow?.document;

    if (!iframeWindow || !doc) {
      throw new Error("exportElementsToPDF: Unable to access iframe document.");
    }

    // 2. Collect full page styles and rebuild each element with its ancestor hierarchy
    const styles: string = collectDocumentStyles();
    const pagesHTML: string = validElements
      .map(
        (el) =>
          `<div class="custom-pdf-page">${cloneWithAncestorHierarchy(el)}</div>`
      )
      .join("\n");

    // 3. Write the isolated document into the iframe
    const loadPromise = new Promise<void>((resolve, reject) => {
      iframe.onload = () => resolve();
      iframe.onerror = () =>
        reject(new Error("exportElementsToPDF: Failed to load print iframe."));
    });

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <base href="${document.baseURI}" />
          <title>${documentTitle}</title>
          ${styles}
          <style>
            @page {
              size: ${pageSize};
              margin: ${margin};
            }
            html, body {
              margin: 0 !important;
              padding: 0 !important;
              width: 100% !important;
              height: auto !important;
              background: #fff !important;
              -webkit-print-color-adjust: exact !important;
              print-color-adjust: exact !important;
            }
            .custom-pdf-page {
              width: 100%;
              height: 100vh;
              box-sizing: border-box;
              display: flex;
              align-items: center;
              justify-content: center;
              break-after: page;
              page-break-after: always;
              break-inside: avoid;
              page-break-inside: avoid;
            }
            .custom-pdf-page:last-child {
              break-after: auto;
              page-break-after: auto;
            }
            ${customStyles}
          </style>
        </head>
        <body>
          ${pagesHTML}
        </body>
      </html>
    `);
    doc.close();

    // Wait for initial document parse
    await loadPromise;

    // 4. Copy <html> and <body> classes/themes/CSS variables
    copyAttributes(document.documentElement, doc.documentElement);
    copyAttributes(document.body, doc.body);

    // 5. Explicitly wait for ALL external stylesheets, fonts, and images to load
    await waitForStylesheets(doc);

    if ("fonts" in doc) {
      await doc.fonts.ready;
    }

    const images = Array.from(doc.querySelectorAll("img"));
    await Promise.all(
      images.map((img) =>
        img.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              img.onload = () => resolve();
              img.onerror = () => resolve();
            })
      )
    );

    // 6. Force layout calculation and wait 2 animation frames so styles are guaranteed painted
    void doc.body.offsetHeight;
    await new Promise<void>((resolve) =>
      iframeWindow.requestAnimationFrame(() =>
        iframeWindow.requestAnimationFrame(() => resolve())
      )
    );

    // 7. Trigger print dialog and wait for completion
    await new Promise<void>((resolve) => {
      let resolved = false;
      const done = () => {
        if (!resolved) {
          resolved = true;
          resolve();
        }
      };

      iframeWindow.addEventListener("afterprint", done, { once: true });
      iframeWindow.focus();
      iframeWindow.print();

      setTimeout(done, 1000);
    });
  } finally {
    cleanup();
  }
}
