import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { POST } from "@/app/api/webhooks/activity-alerts/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  resolveAppUser: vi.fn(),
  dispatchActivityAlert: vi.fn(),
  isActivityAlertEvent: vi.fn((event: string) =>
    [
      "streak.milestone_reached",
      "goal.completed",
      "weekly_summary.ready",
    ].includes(event)
  ),
}));

// after() needs a request scope; here its task just runs straight away.
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (task: () => unknown) => task(),
}));
vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: mocks.resolveAppUser,
}));
vi.mock("@/lib/webhooks", () => ({
  ACTIVITY_ALERT_EVENTS: [
    "streak.milestone_reached",
    "goal.completed",
    "weekly_summary.ready",
  ],
  dispatchActivityAlert: mocks.dispatchActivityAlert,
  isActivityAlertEvent: mocks.isActivityAlertEvent,
}));

function makeRequest(body: unknown): NextRequest {
  return new NextRequest("http://localhost/api/webhooks/activity-alerts", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

describe("POST /api/webhooks/activity-alerts", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-123",
      githubLogin: "alice",
    });
    mocks.resolveAppUser.mockResolvedValue({ id: "user-1" });
  });

  it("returns 401 when the request has no authenticated session", async () => {
    mocks.getServerSession.mockResolvedValue(null);

    const response = await POST(makeRequest({ event: "goal.completed" }));

    expect(response.status).toBe(401);
    expect(mocks.dispatchActivityAlert).not.toHaveBeenCalled();
  });

  it("returns 400 for a null request body without dispatching an alert", async () => {
    const response = await POST(makeRequest(null));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid request body" });
    expect(mocks.dispatchActivityAlert).not.toHaveBeenCalled();
  });

  it("returns 400 for malformed JSON", async () => {
    const response = await POST(makeRequest("{"));

    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: "Invalid JSON body" });
    expect(mocks.dispatchActivityAlert).not.toHaveBeenCalled();
  });

  it("dispatches a valid activity alert with the authenticated user", async () => {
    const response = await POST(
      makeRequest({ event: "goal.completed", data: { goalId: "goal-1" } })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      success: true,
      event: "goal.completed",
    });
    expect(mocks.dispatchActivityAlert).toHaveBeenCalledWith(
      "user-1",
      "goal.completed",
      expect.objectContaining({
        goalId: "goal-1",
        github_login: "alice",
        triggered_at: expect.any(String),
      })
    );
  });
});
