/**
 * Keeps a slow job's request open past Netlify's idle timeout.
 *
 * Netlify's edge drops a request that sends no bytes for 30 seconds
 * ("Inactivity Timeout", 504) even while the function is still working, and
 * the function is stopped with it. Some steps can't be cut smaller: one
 * leaderboard rebuild calls GitHub for every player and took over 30 seconds
 * on a cold Netlify instance (2026-12-09). So a job that is still running
 * after `graceMs` starts streaming: it sends a space every `beatMs` and the
 * JSON result at the end. Leading whitespace is valid JSON, so `jq` and
 * `response.json()` still parse it.
 *
 * A job that finishes within the grace period gets a normal response with
 * its own status. Once streaming has started the status is already 200, so
 * a failure is reported as `{ "error": ... }` in the body; the workflow
 * (hourly-jobs.yml) checks for that field as well as the status.
 */

export interface JobResult {
  status: number;
  body: unknown;
}

export async function keepAliveResponse(
  work: () => Promise<JobResult>,
  { graceMs = 15_000, beatMs = 5_000 } = {}
): Promise<Response> {
  const job = work().catch((error: unknown): JobResult => {
    console.error("[cron] job failed:", error);
    return { status: 500, body: { error: "Job failed" } };
  });
  let timer: ReturnType<typeof setTimeout> | undefined;
  const early = await Promise.race([
    job,
    new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), graceMs);
    }),
  ]);
  clearTimeout(timer);
  if (early) {
    return Response.json(early.body, {
      status: early.status,
      headers: { "Cache-Control": "no-store" },
    });
  }

  const encoder = new TextEncoder();
  let beat: ReturnType<typeof setInterval> | undefined;
  let cancelled = false;
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(encoder.encode(" "));
      beat = setInterval(() => {
        if (!cancelled) controller.enqueue(encoder.encode(" "));
      }, beatMs);
      try {
        const { status, body } = await job;
        if (cancelled) return;
        const payload =
          status >= 400 &&
          !(body && typeof body === "object" && "error" in body)
            ? { error: `Job failed with status ${status}` }
            : body;
        controller.enqueue(encoder.encode(JSON.stringify(payload)));
      } finally {
        clearInterval(beat);
        if (!cancelled) controller.close();
      }
    },
    cancel() {
      cancelled = true;
      clearInterval(beat);
    },
  });
  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    },
  });
}
