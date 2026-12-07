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
/** Appends a non-empty `accountId` query param while leaving unscoped paths untouched. */
function withAccountId(path: string, accountId: string | null): string {
  if (!accountId) return path;
  const url = new URL(path, "http://localhost");
  url.searchParams.set("accountId", accountId);
  return `${url.pathname}${url.search}`;
}

/** Calls the authenticated metric handlers in-process, using their shared cache and GitHub transport. */
export async function loadInsightMetrics(request: Request) {
  const accountId =
    new URL(request.url).searchParams.get("accountId")?.trim() || null;

  return Promise.all([
    readMetric(
      contributions,
      request,
      withAccountId("/api/metrics/contributions?days=90", accountId),
      ["data", "total"]
    ),
    readMetric(prs, request, withAccountId("/api/metrics/prs", accountId), [
      "open",
      "merged",
    ]),
    readMetric(
      streak,
      request,
      withAccountId("/api/metrics/streak", accountId),
      ["current", "longest"]
    ),
    readMetric(
      repos,
      request,
      withAccountId("/api/metrics/repos?days=90", accountId),
      ["repos"]
    ),
  ]);
}
