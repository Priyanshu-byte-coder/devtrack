import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSessionWithToken: vi.fn(),
  githubRequest: vi.fn(),
  resolveAppUser: vi.fn(),
  dispatchToAllWebhooks: vi.fn(),
}));

vi.mock("@/lib/get-session-token", () => ({
  getSessionWithToken: mocks.getSessionWithToken,
}));
vi.mock("@/lib/github-request", () => ({ githubRequest: mocks.githubRequest }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.resolveAppUser }));
vi.mock("@/lib/webhooks", () => ({
  dispatchToAllWebhooks: mocks.dispatchToAllWebhooks,
}));

import { POST } from "@/app/api/webhooks/dispatch/route";

const ok = (body: unknown) => ({ ok: true, json: async () => body });
const commit = (date: string) => ({ commit: { author: { date } } });
const dispatch = () =>
  POST(
    new Request("http://localhost/api/webhooks/dispatch", {
      method: "POST",
      headers: { authorization: "Bearer test-secret" },
      body: JSON.stringify({
        event: "weekly.summary",
        userId: "user-1",
        githubLogin: "alice",
        accessToken: "token",
      }),
    })
  );

describe("summary webhook accuracy", () => {
  beforeEach(() => {
    vi.stubEnv("WEBHOOK_DISPATCH_SECRET", "test-secret");
    vi.clearAllMocks();
    mocks.githubRequest.mockReset();
    mocks.getSessionWithToken.mockResolvedValue({
      session: { githubId: "42", githubLogin: "alice" },
      accessToken: "token",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.dispatchToAllWebhooks.mockResolvedValue(undefined);
  });

  afterEach(() => vi.unstubAllEnvs());

  it("does not send zeros to webhooks when a GitHub search fails", async () => {
    mocks.githubRequest.mockResolvedValue({
      ok: false,
      status: 502,
      headers: new Headers(),
      json: async () => ({}),
    });

    const response = await dispatch();

    expect(response.status).toBe(500);
    expect(mocks.dispatchToAllWebhooks).not.toHaveBeenCalled();
  });

  it("does not send a partial result when GitHub reports incomplete results", async () => {
    mocks.githubRequest
      .mockResolvedValueOnce(
        ok({ total_count: 3, incomplete_results: true, items: [] })
      )
      .mockResolvedValueOnce(ok({ items: [] }));

    const response = await dispatch();

    expect(response.status).toBe(500);
    expect(mocks.dispatchToAllWebhooks).not.toHaveBeenCalled();
  });

  it("counts active days beyond the first 100 commits", async () => {
    const page1 = Array.from({ length: 100 }, () =>
      commit("2026-12-01T10:00:00Z")
    );
    const page2 = [
      commit("2026-12-02T10:00:00Z"),
      commit("2026-12-03T10:00:00Z"),
    ];
    mocks.githubRequest
      .mockResolvedValueOnce(ok({ total_count: 102, items: page1 }))
      .mockResolvedValueOnce(ok({ total_count: 102, items: page2 }))
      .mockResolvedValueOnce(ok({ items: [] }));

    const response = await dispatch();

    expect(response.status).toBe(200);
    const [, , payload] = mocks.dispatchToAllWebhooks.mock.calls[0];
    expect(payload.metrics.commits).toBe(102);
    expect(payload.metrics.activeDays).toBe(3);
    const pages = mocks.githubRequest.mock.calls
      .slice(0, 2)
      .map(([url]) => new URL(url as string).searchParams.get("page"));
    expect(pages).toEqual([null, "2"]);
  });
});
