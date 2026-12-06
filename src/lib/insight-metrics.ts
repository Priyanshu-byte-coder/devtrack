import "server-only";
import { NextRequest } from "next/server";
import { GET as contributions } from "@/app/api/metrics/contributions/route";
import { GET as prs } from "@/app/api/metrics/prs/route";
import { GET as streak } from "@/app/api/metrics/streak/route";
import { GET as repos } from "@/app/api/metrics/repos/route";
export class InsightMetricsUnavailableError extends Error {
  constructor(public readonly response: Response) {
    super("Insight metrics unavailable");
  }
}
async function readMetric(
  handler: (req: NextRequest) => Promise<Response>,
  request: Request,
  path: string,
  required: string[]
) {
  const url = new URL(path, request.url);
  const response = await handler(
    new NextRequest(url, { headers: request.headers })
  );
  if (!response.ok) throw new InsightMetricsUnavailableError(response);
  const value = await response.json();
  if (
    !value ||
    value.complete === false ||
    // The PR endpoint reports authored-PR coverage separately from review coverage.
    (handler === prs && value.summary?.sampled === true) ||
    required.some((key) => !(key in value))
  ) {
    throw new InsightMetricsUnavailableError(
      Response.json({ error: "Metrics are incomplete" }, { status: 503 })
    );
  }
  return value;
}
export interface InsightMetricsOptions {
  /**
   * IANA time zone used to bucket commits into calendar days and hours.
   * Without it the metric handlers fall back to UTC, which shifts every
   * time-of-day signal by the caller's UTC offset.
   */
  timeZone?: string;
}
/** Calls the authenticated metric handlers in-process, using their shared cache and GitHub transport. */
export async function loadInsightMetrics(
  request: Request,
  options: InsightMetricsOptions = {}
) {
  const timeZone = options.timeZone
    ? encodeURIComponent(options.timeZone)
    : null;
  return Promise.all([
    readMetric(
      contributions,
      request,
      `/api/metrics/contributions?days=90${timeZone ? `&timezone=${timeZone}` : ""}`,
      ["data", "total"]
    ),
    readMetric(prs, request, "/api/metrics/prs", ["open", "merged"]),
    readMetric(
      streak,
      request,
      `/api/metrics/streak${timeZone ? `?timezone=${timeZone}` : ""}`,
      ["current", "longest"]
    ),
    readMetric(repos, request, "/api/metrics/repos?days=90", ["repos"]),
  ]);
}
