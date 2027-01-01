// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import { keepAliveResponse } from "@/lib/cron-keepalive";

const later = <T>(ms: number, value: T) =>
  new Promise<T>((resolve) => setTimeout(() => resolve(value), ms));

describe("keepAliveResponse", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("answers a quick job normally, with its own status", async () => {
    const res = await keepAliveResponse(
      async () => ({ status: 409, body: { skipped: true } }),
      { graceMs: 50, beatMs: 10 }
    );
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({ skipped: true });
  });

  it("streams spaces while a slow job runs, then its JSON", async () => {
    const res = await keepAliveResponse(
      () => later(120, { status: 200, body: { hasMore: true } }),
      { graceMs: 20, beatMs: 10 }
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    // Bytes went out before the result, so the edge saw activity.
    expect(text.length).toBeGreaterThan(
      JSON.stringify({ hasMore: true }).length + 2
    );
    expect(text.trimStart()).toBe('{"hasMore":true}');
    expect(JSON.parse(text)).toEqual({ hasMore: true });
  });

  it("reports a slow job's failure in the body, since the status is already sent", async () => {
    const res = await keepAliveResponse(
      () => later(60, { status: 500, body: { message: "boom" } }),
      { graceMs: 10, beatMs: 5 }
    );
    expect(res.status).toBe(200);
    expect(JSON.parse(await res.text())).toEqual({
      error: "Job failed with status 500",
    });
  });

  it("turns a thrown error into an error body without leaking it", async () => {
    const quiet = console.error;
    console.error = () => {};
    const res = await keepAliveResponse(
      async () => {
        throw new Error("secret detail");
      },
      { graceMs: 50, beatMs: 10 }
    );
    console.error = quiet;
    expect(res.status).toBe(500);
    const text = await res.text();
    expect(text).not.toContain("secret detail");
    expect(JSON.parse(text)).toEqual({ error: "Job failed" });
  });

  it("stops heartbeats and skips final writes when the reader cancels before a slow job finishes", async () => {
    vi.useFakeTimers();
    let resolveJob!: (value: { status: number; body: unknown }) => void;
    const jobDone = new Promise<{ status: number; body: unknown }>(
      (resolve) => {
        resolveJob = resolve;
      }
    );

    const responsePromise = keepAliveResponse(() => jobDone, {
      graceMs: 20,
      beatMs: 10,
    });
    await vi.advanceTimersByTimeAsync(20);
    const res = await responsePromise;
    expect(res.status).toBe(200);

    const reader = res.body!.getReader();
    const first = await reader.read();
    expect(first.done).toBe(false);
    expect(new TextDecoder().decode(first.value)).toBe(" ");
    expect(vi.getTimerCount()).toBe(1);

    await reader.cancel();
    expect(vi.getTimerCount()).toBe(0);

    await vi.advanceTimersByTimeAsync(50);
    expect(vi.getTimerCount()).toBe(0);

    resolveJob({ status: 200, body: { ok: true } });
    await jobDone;
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("completes cleanly when a slow job returns an error after the reader cancels", async () => {
    vi.useFakeTimers();
    let resolveJob!: (value: { status: number; body: unknown }) => void;
    const jobDone = new Promise<{ status: number; body: unknown }>(
      (resolve) => {
        resolveJob = resolve;
      }
    );

    const responsePromise = keepAliveResponse(() => jobDone, {
      graceMs: 20,
      beatMs: 10,
    });
    await vi.advanceTimersByTimeAsync(20);
    const res = await responsePromise;
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    expect(vi.getTimerCount()).toBe(0);

    resolveJob({ status: 500, body: { message: "boom" } });
    await jobDone;
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
