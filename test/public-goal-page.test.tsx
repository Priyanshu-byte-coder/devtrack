import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  user: null as Record<string, unknown> | null,
  ilike: vi.fn(),
  from: vi.fn(),
}));

// Only the server build of React has cache().
vi.mock("react", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react")>()),
  cache: (fn: unknown) => fn,
}));
vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => {
      db.from(table);
      const query = {
        select: () => query,
        eq: () => query,
        ilike: (...args: unknown[]) => {
          db.ilike(...args);
          return query;
        },
        single: async () => ({
          data: table === "users" ? db.user : null,
          error: null,
        }),
      };
      return query;
    },
  },
}));

vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

import PublicGoalPage from "@/app/u/[username]/goals/[goalId]/page";

const open = (username: string) =>
  PublicGoalPage({ params: Promise.resolve({ username, goalId: "g1" }) });

describe("public goal page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.user = { id: "u1", github_login: "alice", is_public: true };
  });

  it("matches the username literally", async () => {
    await open("a_b%c\\");

    expect(db.ilike).toHaveBeenCalledWith("github_login", "a\\_b\\%c\\\\");
  });

  it("is not found when the owner's profile is private", async () => {
    db.user = { id: "u1", github_login: "alice", is_public: false };

    await expect(open("alice")).rejects.toThrow("NOT_FOUND");
    expect(db.from).not.toHaveBeenCalledWith("goals");
  });
});
