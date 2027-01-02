/**
 * Releasing the lease without a cursor is recorded as a finished run
 * (cron_jobs.last_success_at), so a run that failed must not do it.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { supabaseQueryStub } from "./supabase-query-stub";

const mocks = vi.hoisted(() => ({
  claim: vi.fn(),
  finish: vi.fn(),
  from: vi.fn(),
  rpc: vi.fn(),
  syncGoals: vi.fn(),
}));

vi.mock("@/lib/cron-batch", () => ({ claimCronBatch: mocks.claim }));
vi.mock("@/lib/supabase-admin", () => ({
  supabaseAdmin: { from: mocks.from, rpc: mocks.rpc },
}));
vi.mock("@/lib/crypto", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/crypto")>()),
  decryptToken: () => "token",
}));
vi.mock("@/lib/goals-sync", () => ({ syncGoalsForUser: mocks.syncGoals }));
vi.mock("@/lib/server-session", () => ({ getServerSession: vi.fn() }));
vi.mock("@/lib/weekly-webhook-stats", () => ({
  getWeeklyWebhookStats: vi.fn(),
}));
vi.mock("@/lib/safe-webhook-fetch", () => ({ safeWebhookFetch: vi.fn() }));

import { GET as goalsSync } from "@/app/api/cron/goals-sync/route";
import { GET as weekly } from "@/app/api/notifications/weekly/route";

const row = (id: string) => ({
  // goals-sync
  user_id: id,
  encrypted_token: "x",
  token_iv: "y",
  users: { github_login: id },
  // weekly: sent just now, so nothing is delivered
  id,
  github_login: id,
  webhook_url: "https://example.com/hook",
  last_weekly_webhook_at: new Date().toISOString(),
});
const page = (rows: unknown[]) =>
  supabaseQueryStub({ data: rows, error: null });
const broken = () =>
  supabaseQueryStub({ data: null, error: { message: "down" } });

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("CRON_SECRET", "secret");
  mocks.claim.mockResolvedValue({ cursor: null, finish: mocks.finish });
  mocks.rpc.mockResolvedValue({ error: null });
});
afterEach(() => vi.unstubAllEnvs());

describe.each([
  ["goals-sync", goalsSync],
  ["weekly webhooks", weekly],
])("%s", (_, GET) => {
  const run = () =>
    GET(
      new NextRequest("http://localhost/", {
        headers: { Authorization: "Bearer secret" },
      })
    );

  it("finishes without a cursor when everyone was done", async () => {
    mocks.from.mockReturnValue(page([row("u1"), row("u2")]));
    expect((await run()).status).toBe(200);
    expect(mocks.finish).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("counts a run with nobody to do as done", async () => {
    mocks.from.mockReturnValue(page([]));
    expect((await run()).status).toBe(200);
    expect(mocks.finish).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("doesn't release the lease when it fails before its first member", async () => {
    mocks.from.mockReturnValue(broken());
    expect((await run()).status).toBe(503);
    expect(mocks.finish).not.toHaveBeenCalled();
  });

  it("keeps its place when it fails after a saved cursor", async () => {
    mocks.claim.mockResolvedValue({ cursor: "u7", finish: mocks.finish });
    mocks.from.mockReturnValue(broken());
    expect((await run()).status).toBe(503);
    expect(mocks.finish).toHaveBeenCalledExactlyOnceWith("u7");
  });

  it("keeps its place when more members are left", async () => {
    const full = Array.from({ length: 100 }, (_, i) => row(`u${i}`));
    mocks.from.mockReturnValueOnce(page(full)).mockReturnValue(broken());
    await run();
    expect(mocks.finish).toHaveBeenCalledExactlyOnceWith("u99");
  });
});
