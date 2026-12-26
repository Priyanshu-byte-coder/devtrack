// @vitest-environment node
import { describe, it, expect } from "vitest";
import { readBoundedText, RequestBodyTooLargeError } from "@/lib/request-body";
describe("bounded request bodies", () => {
  it("rejects a chunked body as soon as byte limit is crossed", async () => {
    let cancelled = false;
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new Uint8Array(5));
        controller.enqueue(new Uint8Array(6));
      },
      cancel() {
        cancelled = true;
      },
    });
    const request = new Request("https://example.com", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(readBoundedText(request, 10)).rejects.toBeInstanceOf(
      RequestBodyTooLargeError
    );
    expect(cancelled).toBe(true);
  });
  it("preserves the size error when cancellation rejects", async () => {
    let cancellations = 0;
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(11));
      },
      cancel() {
        cancellations++;
        return Promise.reject(new Error("stream cleanup failed"));
      },
    });
    const request = new Request("https://example.com", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(readBoundedText(request, 10)).rejects.toBeInstanceOf(
      RequestBodyTooLargeError
    );
    expect(cancellations).toBe(1);
    expect(stream.locked).toBe(false);
  });
  it("counts encoded bytes instead of string characters", async () => {
    await expect(
      readBoundedText(
        new Request("https://example.com", { method: "POST", body: "🔥🔥" }),
        7
      )
    ).rejects.toBeInstanceOf(RequestBodyTooLargeError);
  });
  it("decodes split UTF-8 at the exact byte limit", async () => {
    const text = '{"mode":"🔥"}';
    const bytes = new TextEncoder().encode(text);
    const split = bytes.indexOf(0xf0) + 2; // Inside the four-byte emoji.
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes.subarray(0, split));
        controller.enqueue(bytes.subarray(split));
        controller.close();
      },
    });
    const request = new Request("https://example.com", {
      method: "POST",
      body: stream,
      duplex: "half",
    } as RequestInit);
    await expect(readBoundedText(request, bytes.length)).resolves.toBe(text);
  });
});
