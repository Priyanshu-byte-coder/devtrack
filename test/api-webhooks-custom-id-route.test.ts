import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PATCH } from "@/app/api/webhooks/custom/[id]/route";

const mocks = vi.hoisted(() => ({
  session: vi.fn(),
  user: vi.fn(),
  from: vi.fn(),
  safeUrl: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/resolve-user", () => ({ resolveAppUser: mocks.user }));
vi.mock("@/lib/supabase", () => ({ supabaseAdmin: { from: mocks.from } }));
vi.mock("@/lib/ssrf-protection", () => ({ isSafeUrl: mocks.safeUrl }));
vi.mock("@/lib/github-request", () => ({ githubRequest: vi.fn() }));

const webhook = {
  id: "hook-1",
  name: "Updates",
  url: "https://example.com/events",
  events: ["goal.completed"],
  is_enabled: true,
};
const userId = "owner-1";
const dbError = { message: "Database unavailable" };

function query() {
  return {
    select: vi.fn().mockReturnThis(),
    update: vi.fn().mockReturnThis(),
    delete: vi.fn().mockReturnThis(),
    eq: vi.fn().mockReturnThis(),
    order: vi.fn().mockReturnThis(),
    limit: vi.fn(),
    single: vi.fn(),
    // DELETE awaits the filtered query directly, without single().
    error: null as typeof dbError | null,
  };
}

function expectOwned(q: ReturnType<typeof query>) {
  expect(q.eq).toHaveBeenCalledWith("id", webhook.id);
  expect(q.eq).toHaveBeenCalledWith("user_id", userId);
}

const handlers = { GET, PATCH, DELETE };
function request(method: keyof typeof handlers, body?: string) {
  const req = new NextRequest("https://example.com/api/webhooks/custom/" + webhook.id, {
    method,
    body,
  });
  return handlers[method](req, { params: Promise.resolve({ id: webhook.id }) });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.session.mockResolvedValue({ githubId: 42, githubLogin: "octocat" });
  mocks.user.mockResolvedValue({ id: userId });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe.each(["GET", "PATCH", "DELETE"] as const)("%s custom webhook", (method) => {
  it("rejects a missing session before resolving the user", async () => {
    mocks.session.mockResolvedValue(null);
    const res = await request(method);
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "Unauthorized" });
    expect(mocks.user).not.toHaveBeenCalled();
    expect(mocks.from).not.toHaveBeenCalled();
  });

  it("returns 404 when the session has no app user", async () => {
    mocks.user.mockResolvedValue(null);
    const res = await request(method);
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "User not found" });
    expect(mocks.from).not.toHaveBeenCalled();
  });
});

it.each(["GET", "PATCH"] as const)("%s stops after a failed ownership lookup", async (method) => {
  const lookup = query();
  lookup.single.mockResolvedValue({ data: null, error: dbError });
  mocks.from.mockReturnValueOnce(lookup);
  const res = await request(method, method === "PATCH" ? "{}" : undefined);
  expect(res.status).toBe(404);
  expect(await res.json()).toEqual({ error: "Webhook not found" });
  expectOwned(lookup);
  expect(mocks.from).toHaveBeenCalledTimes(1);
});

describe("GET", () => {
  it.each([
    { data: [{ id: "delivery-1", success: true }] },
    { data: null },
  ])("returns the owned webhook and recent deliveries for $data", async ({ data }) => {
    const config = query();
    config.single.mockResolvedValue({ data: webhook });
    const deliveries = query();
    deliveries.limit.mockResolvedValue({ data });
    mocks.from.mockReturnValueOnce(config).mockReturnValueOnce(deliveries);

    const res = await request("GET");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ webhook, recentDeliveries: data ?? [] });
    expect(mocks.from).toHaveBeenNthCalledWith(1, "webhook_configs");
    expectOwned(config);
    expect(mocks.from).toHaveBeenNthCalledWith(2, "webhook_deliveries");
    expect(deliveries.eq).toHaveBeenCalledWith("webhook_id", webhook.id);
    expect(deliveries.order).toHaveBeenCalledWith("delivered_at", { ascending: false });
    expect(deliveries.limit).toHaveBeenCalledWith(20);
  });
});

describe("PATCH", () => {
  it.each([
    ["{", "Invalid JSON"],
    ["[]", "Invalid request body"],
    ["null", "Invalid request body"],
  ])("rejects %s before querying Supabase", async (body, error) => {
    const res = await request("PATCH", body);
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error });
    expect(mocks.from).not.toHaveBeenCalled();
  });

  function mockLookup() {
    const lookup = query();
    lookup.single.mockResolvedValue({ data: { id: webhook.id } });
    mocks.from.mockReturnValueOnce(lookup);
    return lookup;
  }

  it.each([
    { name: "   " },
    { url: "invalid" },
    { url: webhook.url },
    { events: [] },
    { events: ["unknown"] },
    { is_enabled: "false" },
  ])("rejects invalid fields without writing: %j", async (body) => {
    mockLookup();
    mocks.safeUrl.mockResolvedValue(false);
    const res = await request("PATCH", JSON.stringify(body));
    expect(res.status).toBe(400);
    expect(await res.json()).toEqual({ error: expect.any(String) });
    expect(mocks.from).toHaveBeenCalledTimes(1);
  });

  it("scopes both lookup and update to the owner and preserves false", async () => {
    const lookup = mockLookup();
    const write = query();
    const changes = { is_enabled: false, url: "https://example.com/new" };
    const updated = { ...webhook, ...changes };
    mocks.safeUrl.mockResolvedValue(true);
    write.single.mockResolvedValue({ data: updated, error: null });
    mocks.from.mockReturnValueOnce(write);

    const res = await request("PATCH", JSON.stringify(changes));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ webhook: updated });
    expect(mocks.safeUrl).toHaveBeenCalledWith(changes.url);
    expect(mocks.from).toHaveBeenNthCalledWith(1, "webhook_configs");
    expect(mocks.from).toHaveBeenNthCalledWith(2, "webhook_configs");
    expectOwned(lookup);
    expectOwned(write);
    expect(write.update).toHaveBeenCalledWith({ ...changes, updated_at: expect.any(String) });
  });

  it("returns 500 on update failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockLookup();
    const write = query();
    write.single.mockResolvedValue({ data: null, error: dbError });
    mocks.from.mockReturnValueOnce(write);
    const res = await request("PATCH", '{"events":["goal.created"]}');
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to update webhook" });
  });
});

describe("DELETE", () => {
  it("deletes only the requested webhook for the current owner", async () => {
    const remove = query();
    mocks.from.mockReturnValueOnce(remove);
    const res = await request("DELETE");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ success: true });
    expect(mocks.from).toHaveBeenCalledWith("webhook_configs");
    expect(remove.delete).toHaveBeenCalledOnce();
    expectOwned(remove);
  });

  it("returns 500 on deletion failure", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const remove = query();
    remove.error = dbError;
    mocks.from.mockReturnValueOnce(remove);
    const res = await request("DELETE");
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: "Failed to delete webhook" });
  });
});
