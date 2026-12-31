// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { getToken } from "next-auth/jwt";
import {
  INTERNAL_RENDER_HEADER,
  internalRenderToken,
} from "@/lib/public-page-render-auth";

vi.mock("next-auth/jwt", () => ({ getToken: vi.fn() }));

const request = (path: string, method = "POST", headers: HeadersInit = {}) =>
  new NextRequest(`http://localhost${path}`, {
    method,
    headers: { "x-nf-client-connection-ip": "203.0.113.7", ...headers },
  });

/** The proxy with production limits and an empty memory store. */
async function loadProxy() {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "production");
  return (await import("@/proxy")).proxy;
}

beforeEach(() => {
  vi.mocked(getToken).mockResolvedValue(null);
  vi.stubEnv("TRUSTED_PROXY", "netlify");
  vi.stubEnv("UPSTASH_REDIS_REST_URL", "");
  vi.stubEnv("UPSTASH_REDIS_REST_TOKEN", "");
  vi.stubEnv("NEXTAUTH_URL", "http://localhost");
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("write rate limit", () => {
  it("allows 10 anonymous writes a minute per IP", async () => {
    const proxy = await loadProxy();
    for (let i = 0; i < 10; i++)
      expect((await proxy(request("/api/goals"))).status).toBe(200);
    const res = await proxy(request("/api/goals/1", "DELETE"));
    expect(res.status).toBe(429);
    expect(res.headers.get("retry-after")).toBeTruthy();
    // Reads are not counted.
    expect((await proxy(request("/api/goals", "GET"))).status).toBe(200);
  });

  it("allows 60 writes a minute per signed-in user", async () => {
    vi.mocked(getToken).mockResolvedValue({ githubId: "101" });
    const proxy = await loadProxy();
    for (let i = 0; i < 60; i++)
      expect((await proxy(request("/api/goals", "PATCH"))).status).toBe(200);
    expect((await proxy(request("/api/goals", "PUT"))).status).toBe(429);
  });

  it("leaves webhooks, unsubscribe and auth alone", async () => {
    const proxy = await loadProxy();
    for (const path of [
      "/api/webhooks/github",
      "/api/webhooks/dispatch",
      "/api/unsubscribe",
      "/api/auth/signin/github",
    ])
      for (let i = 0; i < 12; i++)
        expect((await proxy(request(path))).status, path).toBe(200);
  });
});

it("checks the Origin of custom webhook writes", async () => {
  const proxy = await loadProxy();
  const res = await proxy(
    request("/api/webhooks/custom", "POST", { origin: "https://evil.example" })
  );
  expect(res.status).toBe(403);
});

describe("public page cache bypass", () => {
  const rewriteOf = async (path: string, headers: HeadersInit = {}) => {
    vi.stubEnv("PUBLIC_PAGE_CACHE", "on");
    const proxy = await loadProxy();
    const res = await proxy(request(path, "GET", headers));
    const target = res.headers.get("x-middleware-rewrite");
    if (!target) return null;
    const key = new URL(target).pathname.split("/").pop()!;
    return Buffer.from(key, "base64url").toString("utf8");
  };

  it("keys junk and _pub queries like the plain page", async () => {
    expect(await rewriteOf("/u/octocat?zz=123")).toBe("/u/octocat");
    expect(await rewriteOf("/u/octocat?_pub=1")).toBe("/u/octocat");
    expect(
      await rewriteOf("/u/octocat?_pub=1", {
        [INTERNAL_RENDER_HEADER]: "wrong",
      })
    ).toBe("/u/octocat");
  });

  it("lets the handler's signed render request through", async () => {
    expect(
      await rewriteOf("/u/octocat?_pub=1", {
        [INTERNAL_RENDER_HEADER]: internalRenderToken()!,
      })
    ).toBeNull();
  });

  it("doesn't rewrite without a secret, which would loop", async () => {
    vi.stubEnv("NEXTAUTH_SECRET", "");
    expect(await rewriteOf("/u/octocat")).toBeNull();
  });
});

it("limits where scripts can send data and forms can post", async () => {
  const proxy = await loadProxy();
  const res = await proxy(request("/api/goals", "GET"));
  const csp = res.headers.get("content-security-policy")!;
  expect(csp).toContain("form-action 'self' https://github.com");
  expect(csp).not.toMatch(/supabase|upstash|unsplash/);
});
