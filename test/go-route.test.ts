// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const rpc = vi.hoisted(() => vi.fn());
// The real client returns a builder: abortSignal() comes before the answer.
const abortSignal = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    rpc: (...args: unknown[]) => ({
      abortSignal: (signal: AbortSignal) => {
        abortSignal(signal);
        return rpc(...args);
      },
    }),
  },
}));

import { GET } from "@/app/go/[code]/route";

const CHROME =
  "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
const LINK = {
  destination: "/wrapped?year=2026#top",
  source: "whatsapp",
  medium: "community",
  campaign: "woc",
};

const open = (
  code: string,
  headers: Record<string, string> = {},
  method = "GET"
) =>
  GET(
    // The host the platform sees isn't the public one.
    new NextRequest(`https://internal.example/go/${code}?to=//evil.example`, {
      method,
      headers: { "user-agent": CHROME, ...headers },
    }),
    { params: Promise.resolve({ code }) }
  );
const counted = () => rpc.mock.calls.map(([, args]) => args.p_count);

beforeEach(() => {
  vi.stubEnv("NEXTAUTH_URL", "https://devtrack.live");
  vi.stubEnv("TRUSTED_PROXY", "netlify");
  rpc.mockReset().mockResolvedValue({ data: LINK, error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe("GET /go/<code>", () => {
  it("leads to the page, tagged with the exact link, and isn't remembered", async () => {
    const response = await open("WOC-Group");
    expect(rpc).toHaveBeenCalledExactlyOnceWith("open_campaign_link", {
      p_code: "woc-group",
      p_count: true,
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe(
      "https://devtrack.live/wrapped?year=2026&utm_source=whatsapp&utm_medium=community&utm_campaign=woc&utm_content=woc-group#top"
    );
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
  });

  it.each<[string, unknown]>([
    ["an unknown code", { data: null, error: null }],
    ["no table yet", { data: null, error: { code: "PGRST202" } }],
    ...[
      "https://evil.example/",
      "//evil.example",
      "/x/..//evil.example",
      "/go/woc-group",
      "/api/auth/signout",
    ].map((destination): [string, unknown] => [
      destination,
      { data: { ...LINK, destination }, error: null },
    ]),
  ])("leads home for %s", async (_, result) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockResolvedValue(result);
    const response = await open("woc-group");
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("https://devtrack.live/");
    log.mockRestore();
  });

  it("leads home when the database is down", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    rpc.mockRejectedValue(new Error("offline"));
    expect((await open("woc-group")).headers.get("location")).toBe(
      "https://devtrack.live/"
    );
    log.mockRestore();
  });

  it("gives up on a database that doesn't answer", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort());
    rpc.mockImplementation(
      () =>
        new Promise((resolve) => {
          if (abortSignal.mock.lastCall?.[0].aborted)
            resolve({ data: null, error: { code: "", message: "aborted" } });
        })
    );
    expect((await open("woc-group")).headers.get("location")).toBe(
      "https://devtrack.live/"
    );
    expect(timeout.mock.lastCall![0]).toBeLessThanOrEqual(5000);
    timeout.mockRestore();
    log.mockRestore();
  });

  it("doesn't ask the database about a code that can't exist", async () => {
    await open("a");
    await open("woc_group';--");
    expect(rpc).not.toHaveBeenCalled();
  });

  it.each([
    ["LinkedIn's app", `${CHROME} [LinkedInApp]/9.29`],
    ["Telegram's app", `${CHROME} Telegram-Android/11.2`],
    ["a Cubot phone", CHROME.replace("Android 14", "Android 14; CUBOT P80")],
    ["Opera Mini", "Opera/9.80 (Android; Opera Mini/36.2) Presto/2.12"],
  ])("counts people in %s", async (_, agent) => {
    await open("woc-group", { "user-agent": agent });
    expect(counted()).toEqual([true]);
  });

  it.each([
    ["HEAD", {}, "HEAD"],
    ["a prefetch", { "sec-purpose": "prefetch;prerender" }],
    ["an image or script", { "sec-fetch-dest": "image" }],
    ["WhatsApp's preview", { "user-agent": "WhatsApp/2.24.1 A" }],
    [
      "LinkedIn's preview",
      { "user-agent": "LinkedInBot/1.0 (compatible; Mozilla/5.0)" },
    ],
    [
      "Discord's preview",
      { "user-agent": "Mozilla/5.0 (compatible; Discordbot/2.0)" },
    ],
    ["a script", { "user-agent": "curl/8.0" }],
    ["no browser at all", { "user-agent": "" }],
  ] as [string, Record<string, string>, string?][])(
    "redirects %s without counting",
    async (_, headers, method) => {
      const response = await open("woc-group", headers, method);
      expect(counted()).toEqual([false]);
      expect(response.headers.get("location")).toContain("/wrapped?");
    }
  );

  it("stops counting, not redirecting, after 30 clicks a minute from one address", async () => {
    const from = (ip: string) =>
      open("woc-group", { "x-nf-client-connection-ip": ip });
    for (let i = 0; i < 31; i++) await from("203.0.113.9");
    expect(counted().filter(Boolean)).toHaveLength(30);
    expect((await from("203.0.113.9")).status).toBe(302);
    rpc.mockClear();
    await from("203.0.113.10");
    expect(counted()).toEqual([true]);
  });
});
