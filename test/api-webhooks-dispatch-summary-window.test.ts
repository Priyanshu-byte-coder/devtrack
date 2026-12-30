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

const FIXED_NOW = new Date("2026-12-06T12:30:00.000Z");

function searchQuery(callIndex: number) {
  const url = mocks.githubRequest.mock.calls[callIndex][0] as string;
  return new URL(url).searchParams.get("q");
}

describe("summary webhook exact time windows", () => {
  beforeEach(() => {
    vi.stubEnv("WEBHOOK_DISPATCH_SECRET", "test-secret");
    vi.useFakeTimers();
    vi.setSystemTime(FIXED_NOW);
    vi.clearAllMocks();
    mocks.getSessionWithToken.mockResolvedValue({
      session: { githubId: "42", githubLogin: "alice" },
      accessToken: "token",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
    mocks.githubRequest
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ total_count: 2, items: [] }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ items: [] }),
      });
    mocks.dispatchToAllWebhooks.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each([
    ["daily", "2026-12-05T12:30:00.000Z..2026-12-06T12:30:00.000Z"],
    ["weekly", "2026-11-29T12:30:00.000Z..2026-12-06T12:30:00.000Z"],
  ])("requests exact %s commit and PR windows", async (period, range) => {
    const response = await POST(
      new Request("http://localhost/api/webhooks/dispatch", {
        method: "POST",
        headers: { authorization: "Bearer test-secret" },
        body: JSON.stringify({
          event: `${period}.summary`,
          userId: "user-1",
          githubLogin: "alice",
          accessToken: "token",
        }),
      })
    );

    expect(response.status).toBe(200);
    expect(mocks.githubRequest).toHaveBeenCalledTimes(2);
    expect(searchQuery(0)).toBe(`author:alice author-date:${range}`);
    expect(searchQuery(1)).toBe(`type:pr author:alice created:${range}`);
  });
});
