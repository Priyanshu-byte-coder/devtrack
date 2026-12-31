"use client";

import { useMemo, useState } from "react";
import { useSession } from "next-auth/react";
import { useTranslations } from "next-intl";
import { toast } from "sonner";
import { useAccount } from "@/components/AccountContext";
import { useKeepInViewport } from "@/hooks/useKeepInViewport";
import { buildCsv } from "@/lib/export/csv";
import { formatGeneratedTimestamp } from "@/lib/export/format";
import { buildJson } from "@/lib/export/json";
import { drawPdf } from "@/lib/export/pdf";
import type { DayData, Goal, PRData } from "@/lib/export/types";

class JsonExportRateLimitError extends Error {
  constructor(readonly retryAfterSeconds: number | null) {
    super("JSON export rate limit exceeded");
    this.name = "JsonExportRateLimitError";
  }
}

export default function ExportButton() {
  const t = useTranslations("settings.export");
  const { data: session } = useSession();
  const { selectedAccount } = useAccount();
  const [isExportingCSV, setIsExportingCSV] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useKeepInViewport<HTMLDivElement>(menuOpen);
  const [isExportingPDF, setIsExportingPDF] = useState(false);
  const [isExportingJSON, setIsExportingJSON] = useState(false);

  const reportName = useMemo(
    () => session?.githubLogin ?? session?.user?.name ?? "",
    [session]
  );

  const fetchData = async () => {
    const fetchOptions: RequestInit = {
      cache: "no-store",
    };

    // Export the account selected on the dashboard, not always the primary one.
    const accountParam =
      selectedAccount !== null
        ? `accountId=${encodeURIComponent(selectedAccount)}`
        : "";

    const [prRes, goalsRes, contribRes] = await Promise.all([
      fetch(
        `/api/metrics/prs${accountParam ? `?${accountParam}` : ""}`,
        fetchOptions
      ),
      fetch(`/api/goals`, fetchOptions),
      fetch(
        `/api/metrics/contributions?days=365${accountParam ? `&${accountParam}` : ""}`,
        fetchOptions
      ),
    ]);

    const prData: PRData | null = prRes.ok ? await prRes.json() : null;
    const goalsData = goalsRes.ok ? await goalsRes.json() : { goals: [] };

    const contribDataRaw = contribRes.ok
      ? await contribRes.json()
      : { data: {} };

    const contribData: DayData[] = Object.entries(contribDataRaw.data ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([day, commits]) => ({ day, commits: commits as number }));

    return {
      prData,
      contribData,
      goalsData: goalsData?.goals as Goal[],
    };
  };

  const downloadFile = (content: string, filename: string, type: string) => {
    const blob = new Blob([content], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const exportCSV = async () => {
    setIsExportingCSV(true);
    try {
      const data = await fetchData();
      const csv = buildCsv({
        ...data,
        reportName,
        generatedAt: formatGeneratedTimestamp(),
      });

      downloadFile(csv, "dashboard-metrics.csv", "text/csv");
      toast.success(t("csvSuccess"));
    } catch (error) {
      console.error("CSV export failed:", error);

      toast.error(t("csvError"));
    } finally {
      setIsExportingCSV(false);
    }
  };

  const exportPDF = async () => {
    setIsExportingPDF(true);
    try {
      // The PDF library is large; load it only when someone exports a PDF,
      // not on every dashboard visit.
      const [data, { default: JsPDF }, { default: autoTable }] =
        await Promise.all([
          fetchData(),
          import("jspdf"),
          import("jspdf-autotable"),
        ]);
      const doc = new JsPDF();
      drawPdf(doc, autoTable, {
        ...data,
        reportName,
        generatedAt: formatGeneratedTimestamp(),
      });

      doc.save(
        `devtrack-export-${reportName || "metrics"}-${new Date().toISOString().slice(0, 10)}.pdf`
      );
      toast.success(t("pdfSuccess"));
    } catch (error) {
      console.error("PDF export failed:", error);

      toast.error(t("pdfError"));
    } finally {
      setIsExportingPDF(false);
    }
  };

  const exportJSON = async () => {
    setIsExportingJSON(true);
    try {
      const data = await fetchData();

      const dbExportRes = await fetch("/api/user/data-export", {
        cache: "no-store",
      });

      if (dbExportRes.status === 429) {
        const errorBody: unknown = await dbExportRes.json().catch(() => null);
        const retryAfterValue =
          errorBody &&
          typeof errorBody === "object" &&
          "retryAfterSeconds" in errorBody
            ? (errorBody as { retryAfterSeconds?: unknown }).retryAfterSeconds
            : null;
        const retryAfterHeader = dbExportRes.headers.get("Retry-After");
        const retryAfterCandidate =
          typeof retryAfterValue === "number"
            ? retryAfterValue
            : retryAfterHeader
              ? Number(retryAfterHeader)
              : Number.NaN;
        const retryAfterSeconds =
          Number.isFinite(retryAfterCandidate) && retryAfterCandidate >= 0
            ? Math.ceil(retryAfterCandidate)
            : null;
        throw new JsonExportRateLimitError(retryAfterSeconds);
      }

      const dbExportData = dbExportRes.ok ? await dbExportRes.json() : null;

      // Include full database dump if Supabase is connected
      const json = buildJson(
        { ...data, reportName, generatedAt: formatGeneratedTimestamp() },
        dbExportData?.sections || null
      );

      downloadFile(
        json,
        `devtrack-export-${reportName || "metrics"}-${new Date().toISOString().slice(0, 10)}.json`,
        "application/json"
      );
      toast.success(t("jsonSuccess"));
    } catch (error) {
      if (error instanceof JsonExportRateLimitError) {
        toast.error(
          error.retryAfterSeconds === null
            ? t("jsonRateLimited")
            : t("jsonRateLimitedWithRetry", {
                seconds: error.retryAfterSeconds,
              })
        );
      } else {
        console.error("JSON export failed:", error);
        toast.error(t("jsonError"));
      }
    } finally {
      setIsExportingJSON(false);
    }
  };

  const busy = isExportingCSV || isExportingPDF || isExportingJSON;
  const formats = [
    { label: "CSV", run: exportCSV, pending: isExportingCSV },
    { label: "PDF", run: exportPDF, pending: isExportingPDF },
    { label: "JSON", run: exportJSON, pending: isExportingJSON },
  ];

  return (
    <details
      className="group relative"
      onToggle={(e) => setMenuOpen(e.currentTarget.open)}
    >
      <summary
        className="flex cursor-pointer list-none items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--control)] px-4 py-2 text-sm font-medium text-[var(--card-foreground)] transition-colors hover:border-[var(--accent)] [&::-webkit-details-marker]:hidden"
        suppressHydrationWarning
      >
        <svg
          aria-hidden="true"
          className={`h-4 w-4 ${busy ? "animate-bounce" : ""}`}
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M4 16v1a3 3 0 003 3h10a3 3 0 003-3v-1m-4-4l-4 4m0 0l-4-4m4 4V4"
          />
        </svg>
        {busy ? t("exporting") : t("button")}
        <svg
          aria-hidden="true"
          className="h-3.5 w-3.5 transition-transform group-open:rotate-180"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M19 9l-7 7-7-7"
          />
        </svg>
      </summary>
      <div
        ref={menuRef}
        className={`absolute right-0 z-30 mt-2 flex w-44 flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--card)] py-1 shadow-lg`}
      >
        {formats.map(({ label, run, pending }) => (
          <button
            key={label}
            type="button"
            onClick={(event) => {
              event.currentTarget.closest("details")?.removeAttribute("open");
              void run();
            }}
            disabled={pending}
            aria-label={t("ariaLabel", { format: label })}
            className="px-4 py-2 text-left text-sm text-[var(--card-foreground)] transition-colors hover:bg-[var(--card-muted)] disabled:opacity-50"
          >
            {pending
              ? t("exportingFormat", { format: label })
              : t("exportFormat", { format: label })}
          </button>
        ))}
      </div>
    </details>
  );
}
