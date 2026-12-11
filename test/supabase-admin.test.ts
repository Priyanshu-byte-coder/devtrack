import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

describe("supabase-admin env validation", () => {
  beforeEach(() => {
    vi.resetModules();
  });
  afterEach(() => {
    vi.doUnmock("@supabase/supabase-js");
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("selects public widget preferences when looking up a public user", async () => {
    vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
    vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-service-role-key");

    const user = {
      id: "user-1",
      github_id: "1",
      github_login: "octocat",
      bio: null,
      is_public: true,
      public_widgets: ["streak", "contributions"],
      created_at: "2026-01-01T00:00:00.000Z",
      updated_at: "2026-01-01T00:00:00.000Z",
    };
    let query: Record<string, any>;
    const single = vi
      .fn()
      .mockResolvedValueOnce({ data: null, error: { code: "42703" } })
      .mockResolvedValueOnce({ data: user, error: null });
    query = {
      select: vi.fn(() => query),
      ilike: vi.fn(() => query),
      eq: vi.fn(() => query),
      single,
    };
    const from = vi.fn(() => query);

    vi.doMock("server-only", () => ({}));
    vi.doMock("@supabase/supabase-js", () => ({
      createClient: () => ({ from }),
    }));

    const { getUserByUsername } = await import("@/lib/supabase-admin");
    await expect(getUserByUsername("octocat")).resolves.toMatchObject({
      public_widgets: ["streak", "contributions"],
    });

    expect(query.select.mock.calls).toHaveLength(2);
    expect(query.select.mock.calls[0][0]).toContain("public_widgets");
    expect(query.select.mock.calls[1][0]).not.toContain("public_widgets");
    expect(single).toHaveBeenCalledTimes(2);
  });

  describe("getValidatedAdminEnv", () => {
    it("returns url and serviceRoleKey when both env vars are valid", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-service-role-key-123");

      // Re-evaluate the module to pick up stubbed env vars
      await import("@/lib/supabase-admin");

      // Access getValidatedAdminEnv by re-importing after env is set
      // We verify indirectly: isSupabaseAdminAvailable should be true
      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(true);
    });

    it("returns null when NEXT_PUBLIC_SUPABASE_URL contains placeholder", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://placeholder.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-key");

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });

    it("returns null when SUPABASE_SERVICE_ROLE_KEY contains placeholder", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "placeholder-key");

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });

    it("returns null when NEXT_PUBLIC_SUPABASE_URL is missing", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-key");

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });

    it("returns null when SUPABASE_SERVICE_ROLE_KEY is missing", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });

    it("returns null when both env vars are empty strings", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });

    it("returns null when NEXT_PUBLIC_SUPABASE_URL is undefined", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", undefined as any);
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-key");

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });

    it("treats placeholder anywhere in URL as invalid", async () => {
      vi.stubEnv(
        "NEXT_PUBLIC_SUPABASE_URL",
        "https://my-placeholder-project.supabase.co"
      );
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-key");

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });

    it("treats placeholder anywhere in service role key as invalid", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
      vi.stubEnv(
        "SUPABASE_SERVICE_ROLE_KEY",
        "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.placeholder.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InBsYWNlaG9sZGVyIiwicm9sZSI6InNlcnZpY2Vfcm9sZSJ9"
      );

      const { isSupabaseAdminAvailable } = await import("@/lib/supabase-admin");
      expect(isSupabaseAdminAvailable).toBe(false);
    });
  });

  describe("isSupabaseAdminAvailable", () => {
    it("is true when both env vars are valid", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-key");

      const mod = await import("@/lib/supabase-admin");
      expect(mod.isSupabaseAdminAvailable).toBe(true);
    });

    it("is false when url contains placeholder", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://placeholder.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-key");

      const mod = await import("@/lib/supabase-admin");
      expect(mod.isSupabaseAdminAvailable).toBe(false);
    });

    it("is false when service role key contains placeholder", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "placeholder_service_role_key");

      const mod = await import("@/lib/supabase-admin");
      expect(mod.isSupabaseAdminAvailable).toBe(false);
    });

    it("is false when url is missing", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "valid-key");

      const mod = await import("@/lib/supabase-admin");
      expect(mod.isSupabaseAdminAvailable).toBe(false);
    });

    it("is false when service role key is missing", async () => {
      vi.stubEnv("NEXT_PUBLIC_SUPABASE_URL", "https://my-project.supabase.co");
      vi.stubEnv("SUPABASE_SERVICE_ROLE_KEY", "");

      const mod = await import("@/lib/supabase-admin");
      expect(mod.isSupabaseAdminAvailable).toBe(false);
    });
  });
});
