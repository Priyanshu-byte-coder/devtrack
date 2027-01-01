import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/notifications/route";

const mocks = vi.hoisted(() => ({
  getServerSession: vi.fn(),
  supabaseFrom: vi.fn(),
}));

vi.mock("@/lib/server-session", () => ({
  getServerSession: mocks.getServerSession,
}));

vi.mock("@/lib/auth", () => ({
  authOptions: {},
}));

vi.mock("@/lib/supabase", () => ({
  isSupabaseAdminAvailable: true,
  supabaseAdmin: {
    from: mocks.supabaseFrom,
  },
}));

const PAGE_SIZE = 10;

/** The newest page of notifications: ten unread rows. */
const unreadPage = Array.from({ length: PAGE_SIZE }, (_, i) => ({
  id: `notif-${i + 1}`,
  type: "pull_request",
  message: `PR #${i + 1} was reviewed`,
  read: false,
  created_at: `2026-05-${String(20 - i).padStart(2, "0")}T10:00:00Z`,
}));

/**
 * A database with `unreadTotal` unread notifications, of which the route's
 * first page can only return PAGE_SIZE rows.
 */
function setupSupabase(unreadTotal: number) {
  mocks.supabaseFrom.mockImplementation((table: string) => {
    if (table === "users") {
      return {
        select: vi.fn().mockReturnValue({
          eq: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: { id: "user-uuid-1" },
              error: null,
            }),
          }),
        }),
      };
    }

    if (table === "notifications") {
      const rows = unreadPage.slice(0, Math.min(PAGE_SIZE, unreadTotal));
      return {
        select: vi.fn().mockImplementation((_columns: string, options: any) => {
          // A head count is answered by the database, not by the page below.
          if (options?.count === "exact") {
            return {
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockResolvedValue({
                  count: unreadTotal,
                  error: null,
                }),
              }),
            };
          }
          return {
            eq: vi.fn().mockReturnValue({
              order: vi.fn().mockReturnValue({
                limit: vi.fn().mockResolvedValue({ data: rows, error: null }),
              }),
            }),
          };
        }),
      };
    }

    return {};
  });
}

describe("GET /api/notifications — unread count", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.getServerSession.mockResolvedValue({
      githubId: "gh-12345",
      user: { name: "Test User" },
    });
  });

  it("counts every unread notification, not only the ten it lists", async () => {
    setupSupabase(12);

    const res = await GET();
    expect(res.status).toBe(200);

    const body = await res.json();
    expect(body.notifications).toHaveLength(PAGE_SIZE);
    // Two unread notifications sit behind the first page; the bell still has
    // to know about them.
    expect(body.unreadCount).toBe(12);
  });

  it("reports a count below the page size as-is", async () => {
    setupSupabase(3);

    const res = await GET();
    const body = await res.json();
    expect(body.unreadCount).toBe(3);
  });
});
