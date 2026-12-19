import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/contact/route";
import {
  checkContactRateLimit,
  getContactClientIp,
} from "@/lib/contact-rate-limit";

vi.mock("@/lib/contact-rate-limit", () => ({
  checkContactRateLimit: vi.fn(),
  getContactClientIp: vi.fn(),
}));

const originalEnv = { ...process.env };

function makeRequest(body: unknown, rawText?: string): NextRequest {
  return new NextRequest("http://localhost:3000/api/contact", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: rawText !== undefined ? rawText : JSON.stringify(body),
  });
}

describe("POST /api/contact", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    process.env = {
      ...originalEnv,
      RESEND_API_KEY: "re_test_key",
      RESEND_FROM_EMAIL: "noreply@devtrack.test",
      CONTACT_TO_EMAIL: "team@devtrack.test",
    };
    vi.mocked(getContactClientIp).mockReturnValue("127.0.0.1");
    vi.mocked(checkContactRateLimit).mockReturnValue({
      allowed: true,
      remaining: 2,
      reset: Math.ceil(Date.now() / 1000) + 3600,
    });
  });

  afterEach(() => {
    process.env = originalEnv;
    vi.unstubAllGlobals();
  });

  it("returns 429 when the rate limiter says no", async () => {
    vi.mocked(checkContactRateLimit).mockReturnValue({
      allowed: false,
      remaining: 0,
      reset: Math.ceil(Date.now() / 1000) + 120,
    });

    const res = await POST(
      makeRequest({ name: "Ada", email: "ada@example.com", message: "Hello" })
    );
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBeTruthy();
    expect(await res.json()).toEqual({
      error: "Too many contact submissions. Please try again in an hour.",
    });
  });

  it("returns 400 for malformed JSON body", async () => {
    const res = await POST(makeRequest(null, "{bad-json"));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: "Invalid request body" });
  });

  it("returns 400 when the JSON body is null or an array", async () => {
    for (const raw of ["null", "[]"]) {
      const res = await POST(makeRequest(null, raw));
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid request body" });
    }
    expect(checkContactRateLimit).not.toHaveBeenCalled();
  });

  it("returns 400 when required fields are missing or email is invalid", async () => {
    const missingRes = await POST(
      makeRequest({ name: "Ada", email: "", message: "Hello" })
    );
    expect(missingRes.status).toBe(400);
    expect(await missingRes.json()).toEqual({
      error: "Name, email, and message are required.",
    });

    const invalidEmailRes = await POST(
      makeRequest({ name: "Ada", email: "not-an-email", message: "Hello" })
    );
    expect(invalidEmailRes.status).toBe(400);
    expect(await invalidEmailRes.json()).toEqual({
      error: "Please enter a valid email address.",
    });
  });

  it("silently succeeds when honeypot field is populated", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(
      makeRequest({
        name: "Bot",
        email: "bot@example.com",
        message: "Spam",
        website: "https://spam.example",
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns 503 when email configuration is missing", async () => {
    delete process.env.RESEND_API_KEY;

    const res = await POST(
      makeRequest({ name: "Ada", email: "ada@example.com", message: "Hello" })
    );
    expect(res.status).toBe(503);
  });

  it("returns 502 when Resend API responds with an error", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("upstream error", { status: 500 }))
    );

    const res = await POST(
      makeRequest({ name: "Ada", email: "ada@example.com", message: "Hello" })
    );
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({
      error: "Failed to send your message. Please try again later.",
    });
    consoleSpy.mockRestore();
  });

  it("returns 502 and logs when the Resend fetch fails with a network error", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const networkError = new TypeError("fetch failed");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(networkError));

    try {
      const res = await POST(
        makeRequest({ name: "Ada", email: "ada@example.com", message: "Hello" })
      );
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({
        error: "Failed to send your message. Please try again later.",
      });
      expect(consoleSpy).toHaveBeenCalledWith(
        "Contact email send failed:",
        networkError
      );
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("returns 502 and logs when the Resend fetch times out or aborts", async () => {
    const consoleSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    const timeoutError = new DOMException(
      "The operation was aborted due to timeout",
      "TimeoutError"
    );
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(timeoutError));

    try {
      const res = await POST(
        makeRequest({ name: "Ada", email: "ada@example.com", message: "Hello" })
      );
      expect(res.status).toBe(502);
      expect(await res.json()).toEqual({
        error: "Failed to send your message. Please try again later.",
      });
      expect(consoleSpy).toHaveBeenCalledWith(
        "Contact email send failed:",
        timeoutError
      );
    } finally {
      consoleSpy.mockRestore();
    }
  });

  it("sends email and returns 200 { success: true } on valid submission", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(
        new Response(JSON.stringify({ id: "email_1" }), { status: 200 })
      );
    vi.stubGlobal("fetch", fetchMock);

    const res = await POST(
      makeRequest({
        name: "Ada <Lovelace>",
        email: "ada@example.com",
        message: "Hello & welcome",
      })
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe("https://api.resend.com/emails");
    expect((init as RequestInit).signal).toBeInstanceOf(AbortSignal);
    const sent = JSON.parse((init as RequestInit).body as string);
    expect(sent.reply_to).toBe("ada@example.com");
    expect(sent.html).toContain("Ada &lt;Lovelace&gt;");
    expect(sent.html).toContain("Hello &amp; welcome");
  });
});
