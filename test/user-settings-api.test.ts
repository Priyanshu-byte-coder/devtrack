import { describe, it, expect, vi, beforeEach } from "vitest";
import { GET, PATCH } from "@/app/api/user/settings/route";
import { NextRequest } from "next/server";
import { getServerSession } from "@/lib/server-session";
import { resolveAppUser } from "@/lib/resolve-user";
import { encryptToken } from "@/lib/crypto";

// Mock next-auth
vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

// Mock resolve-user
vi.mock("@/lib/resolve-user", () => ({
  resolveAppUser: vi.fn(),
}));

// Mock crypto
vi.mock("@/lib/crypto", () => ({
  encryptToken: vi
    .fn()
    .mockReturnValue({ encrypted: "encrypted-val", iv: "iv-val" }),
}));

// Mock Supabase admin client methods
const mockSingle = vi.fn();
const mockEq = vi.fn().mockReturnValue({ single: mockSingle });
const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
const mockUpdate = vi.fn();
const mockFrom = vi.fn().mockImplementation((table: string) => {
  return {
    select: mockSelect,
    update: mockUpdate,
  };
});

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => mockFrom(table),
  },
}));

// GET caches its response for 5 minutes in a module-level store. Left real, the
// first test to run would populate it and every later test would be served that
// payload instead of hitting the mocked database.
const mockCacheGet = vi.fn();
const mockCacheSet = vi.fn();
const mockCacheDelete = vi.fn();
vi.mock("@/lib/metrics-cache", () => ({
  cacheGet: (...args: unknown[]) => mockCacheGet(...args),
  cacheSet: (...args: unknown[]) => mockCacheSet(...args),
  cacheDelete: (...args: unknown[]) => mockCacheDelete(...args),
}));

describe("User Settings API Endpoints", () => {
  beforeEach(() => {
    // resetAllMocks, not clearAllMocks: clearAllMocks only wipes call history,
    // so a mockResolvedValue set inside one test leaks into the next and the
    // defaults configured below never take effect. Every mock therefore has to
    // be (re)wired here rather than once at module scope.
    vi.resetAllMocks();

    mockFrom.mockImplementation(() => ({
      select: mockSelect,
      update: mockUpdate,
    }));
    mockCacheGet.mockResolvedValue(null);
    mockCacheSet.mockResolvedValue(undefined);
    mockCacheDelete.mockResolvedValue(undefined);
    (encryptToken as any).mockReturnValue({
      encrypted: "encrypted-val",
      iv: "iv-val",
    });

    // Default mock data returned from database select
    mockSingle.mockResolvedValue({
      data: {
        id: "user-uuid-123",
        github_login: "test-user",
        is_public: true,
        public_since: null,
        show_weekly_goals: false,
        leaderboard_opt_in: true,
        pinned_repos: ["repo-1"],
        wakatime_api_key_encrypted: "encrypted-key",
        wakatime_api_key_iv: "iv",
        weekly_digest_opt_in: false,
        discord_webhook_url: null,
        timezone: "UTC",
        preferred_locale: "en",
      },
      error: null,
    });

    // Default select/eq chain
    mockSelect.mockReturnValue({
      eq: mockEq.mockReturnValue({
        single: mockSingle,
      }),
    });

    // Default mock implementation for database updates
    mockUpdate.mockImplementation((updatesObj: any) => {
      return {
        eq: vi.fn().mockReturnValue({
          select: vi.fn().mockReturnValue({
            single: vi.fn().mockResolvedValue({
              data: {
                id: "user-uuid-123",
                github_login: "test-user",
                is_public:
                  updatesObj.is_public !== undefined
                    ? updatesObj.is_public
                    : true,
                leaderboard_opt_in:
                  updatesObj.leaderboard_opt_in !== undefined
                    ? updatesObj.leaderboard_opt_in
                    : true,
                pinned_repos:
                  updatesObj.pinned_repos !== undefined
                    ? updatesObj.pinned_repos
                    : ["repo-1"],
                wakatime_api_key_encrypted:
                  updatesObj.wakatime_api_key_encrypted !== undefined
                    ? updatesObj.wakatime_api_key_encrypted
                    : "encrypted-key",
                wakatime_api_key_iv:
                  updatesObj.wakatime_api_key_iv !== undefined
                    ? updatesObj.wakatime_api_key_iv
                    : "iv",
                weekly_digest_opt_in:
                  updatesObj.weekly_digest_opt_in !== undefined
                    ? updatesObj.weekly_digest_opt_in
                    : false,
                discord_webhook_url:
                  updatesObj.discord_webhook_url !== undefined
                    ? updatesObj.discord_webhook_url
                    : null,
                timezone:
                  updatesObj.timezone !== undefined
                    ? updatesObj.timezone
                    : "UTC",
                public_since:
                  updatesObj.public_since !== undefined
                    ? updatesObj.public_since
                    : null,
                show_weekly_goals:
                  updatesObj.show_weekly_goals !== undefined
                    ? updatesObj.show_weekly_goals
                    : false,
                preferred_locale:
                  updatesObj.preferred_locale !== undefined
                    ? updatesObj.preferred_locale
                    : "en",
              },
              error: null,
            }),
          }),
        }),
      };
    });

    // Default session and user resolution
    (getServerSession as any).mockResolvedValue({
      githubId: "12345",
      githubLogin: "test-user",
    });

    (resolveAppUser as any).mockResolvedValue({
      id: "user-uuid-123",
      github_id: "12345",
      github_login: "test-user",
    });
  });

  describe("GET /api/user/settings", () => {
    it("returns 401 when user is not authenticated", async () => {
      (getServerSession as any).mockResolvedValue(null);

      const req = new NextRequest("http://localhost/api/user/settings");
      const res = await GET(req);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    });

    it("returns 500 when resolving user fails", async () => {
      (resolveAppUser as any).mockResolvedValue(null);

      const req = new NextRequest("http://localhost/api/user/settings");
      const res = await GET(req);
      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to fetch user settings",
      });
    });

    it("falls back to older settings columns only when a column is missing", async () => {
      mockSingle
        .mockResolvedValueOnce({
          data: null,
          error: { code: "42703", message: "column is missing" },
        })
        .mockResolvedValueOnce({
          data: {
            id: "user-uuid-123",
            github_login: "test-user",
            is_public: true,
            public_since: null,
            show_weekly_goals: false,
            leaderboard_opt_in: true,
            pinned_repos: ["repo-1"],
            wakatime_api_key_encrypted: "encrypted-key",
            wakatime_api_key_iv: "iv",
            webhook_url: null,
            preferred_locale: "en",
          },
          error: null,
        });

      const req = new NextRequest("http://localhost/api/user/settings");
      const res = await GET(req);

      expect(res.status).toBe(200);
      expect((await res.json()).public_widgets).toEqual([
        "streak",
        "contributions",
        "opensource",
      ]);
      expect(mockSingle).toHaveBeenCalledTimes(2);
      expect(mockCacheSet).toHaveBeenCalledOnce();
    });

    it("returns 500 and does not cache when a settings query fails", async () => {
      mockSingle.mockResolvedValueOnce({
        data: null,
        error: { code: "08006", message: "connection dropped" },
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        headers: { cookie: "devtrack-locale=es" },
      });
      const res = await GET(req);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to fetch user settings",
      });
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(mockSingle).toHaveBeenCalledOnce();
      expect(mockCacheSet).not.toHaveBeenCalled();
    });

    it("returns 500 and does not cache when every supported column set is missing columns", async () => {
      const missingColumn = {
        data: null,
        error: { code: "42703", message: "column is missing" },
      };
      mockSingle
        .mockResolvedValueOnce(missingColumn)
        .mockResolvedValueOnce(missingColumn)
        .mockResolvedValueOnce(missingColumn);

      const req = new NextRequest("http://localhost/api/user/settings", {
        headers: { cookie: "devtrack-locale=es" },
      });
      const res = await GET(req);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to fetch user settings",
      });
      expect(res.headers.get("set-cookie")).toBeNull();
      expect(mockSingle).toHaveBeenCalledTimes(3);
      expect(mockCacheSet).not.toHaveBeenCalled();
    });

    it("successfully retrieves user settings", async () => {
      const req = new NextRequest("http://localhost/api/user/settings");
      const res = await GET(req);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        id: "user-uuid-123",
        github_login: "test-user",
        is_public: true,
        public_since: null,
        show_weekly_goals: false,
        leaderboard_opt_in: true,
        weekly_digest_opt_in: false,
        pinned_repos: ["repo-1"],
        has_wakatime_key: true,
        discord_webhook_url: null,
        webhook_url: null,
        timezone: "UTC",
        bio: "",
        discord_muted_until: null,
        preferred_locale: "en",
        public_widgets: ["streak", "contributions", "opensource"],
        seen_onboarding: false,
      });
    });

    it("returns seen_onboarding so the tour is not shown again", async () => {
      // Regression: the flag was saved by PATCH but never returned, so the
      // dashboard tour reappeared on every load.
      const settingsRow = (await mockSingle.getMockImplementation()?.()) as
        { data: Record<string, unknown> } | undefined;
      mockSingle.mockResolvedValueOnce({
        data: { ...(settingsRow?.data ?? {}), seen_onboarding: true },
        error: null,
      });

      const req = new NextRequest("http://localhost/api/user/settings");
      const res = await GET(req);
      expect(res.status).toBe(200);
      expect((await res.json()).seen_onboarding).toBe(true);
    });

    it("sets the locale cookie from preferred_locale on successful GET", async () => {
      const settingsRow = (await mockSingle.getMockImplementation()?.()) as
        { data: Record<string, unknown> } | undefined;
      mockSingle.mockResolvedValueOnce({
        data: { ...(settingsRow?.data ?? {}), preferred_locale: "es" },
        error: null,
      });

      const req = new NextRequest("http://localhost/api/user/settings");
      const res = await GET(req);

      expect(res.status).toBe(200);
      expect((await res.json()).preferred_locale).toBe("es");
      expect(res.headers.get("set-cookie")).toContain("devtrack-locale=es");
    });
  });

  describe("PATCH /api/user/settings", () => {
    it("returns 401 when user is not authenticated", async () => {
      (getServerSession as any).mockResolvedValue(null);

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ is_public: false }),
      });
      const res = await PATCH(req);
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: "Unauthorized" });
    });

    it("returns 404 when user is not found in database", async () => {
      (resolveAppUser as any).mockResolvedValue(null);

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ is_public: false }),
      });
      const res = await PATCH(req);
      expect(res.status).toBe(404);
      expect(await res.json()).toEqual({ error: "User not found" });
    });

    it("returns 400 when the PATCH body is not a JSON object", async () => {
      for (const body of ["null", "[]"]) {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body,
        });
        const res = await PATCH(req);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "Invalid request body" });
      }

      expect(mockSingle).not.toHaveBeenCalled();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("returns 500 without updating when settings cannot be fetched", async () => {
      mockSingle.mockResolvedValueOnce({
        data: null,
        error: { code: "08006", message: "connection dropped" },
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ is_public: false }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({
        error: "Failed to fetch user settings",
      });
      expect(mockSingle).toHaveBeenCalledOnce();
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("returns 400 when request body is invalid JSON", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: "invalid-json",
      });
      const res = await PATCH(req);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Invalid request body" });
    });

    it("returns 500 when persisting the settings update fails", async () => {
      mockUpdate.mockReturnValue({
        eq: () => ({
          select: () => ({
            single: async () => ({
              data: null,
              error: { message: "DB Error" },
            }),
          }),
        }),
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ is_public: false }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(500);
      expect(await res.json()).toEqual({ error: "Failed to update settings" });
    });

    it("returns 400 when pinning more than 3 repositories", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          pinned_repos: ["repo-1", "repo-2", "repo-3", "repo-4"],
        }),
      });
      const res = await PATCH(req);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Maximum 3 pins allowed" });
    });

    it("refuses pins that aren't owner/name before saving", async () => {
      for (const pins of [
        ["repo-1"],
        ["owner/repo/extra"],
        ["../installation/repositories"],
        ["owner/.."],
        ["owner/repo%2F..%2Fx"],
        [42],
      ]) {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ pinned_repos: pins }),
        });
        const res = await PATCH(req);
        expect(res.status, JSON.stringify(pins)).toBe(400);
        expect(await res.json()).toEqual({
          error: "Pinned repositories must be owner/name",
        });
      }
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("saves each pin once", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          pinned_repos: [
            "test-user/a.b_c-d",
            "test-user/a.b_c-d",
            "Test-User/A.B_C-D",
          ],
        }),
      });
      const res = await PATCH(req);
      expect(res.status).toBe(200);
      expect((await res.json()).pinned_repos).toEqual(["test-user/a.b_c-d"]);
    });

    it("ignores null settings values (treated as field omission) and does not update database", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          is_public: null,
          leaderboard_opt_in: null,
          pinned_repos: null,
        }),
      });
      const res = await PATCH(req);
      expect(res.status).toBe(200);

      // Verify returned value contains existing fields unchanged
      expect(await res.json()).toEqual({
        id: "user-uuid-123",
        github_login: "test-user",
        is_public: true,
        public_since: null,
        show_weekly_goals: false,
        leaderboard_opt_in: true,
        weekly_digest_opt_in: false,
        pinned_repos: ["repo-1"],
        has_wakatime_key: true,
        discord_webhook_url: null,
        webhook_url: null,
        timezone: "UTC",
        bio: "",
        discord_muted_until: null,
        preferred_locale: "en",
        public_widgets: ["streak", "contributions", "opensource"],
      });

      // Verify that no database updates were triggered (mockUpdate not called because updates is empty)
      expect(mockUpdate).not.toHaveBeenCalled();
    });

    it("applies updates when valid fields are supplied in PATCH body", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          is_public: false,
          pinned_repos: ["test-user/repo-2", "test-user/repo-3"],
        }),
      });
      const res = await PATCH(req);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({
        id: "user-uuid-123",
        github_login: "test-user",
        is_public: false,
        public_since: null,
        show_weekly_goals: false,
        leaderboard_opt_in: true,
        weekly_digest_opt_in: false,
        pinned_repos: ["test-user/repo-2", "test-user/repo-3"],
        has_wakatime_key: true,
        discord_webhook_url: null,
        webhook_url: null,
        timezone: "UTC",
        bio: "",
        discord_muted_until: null,
        preferred_locale: "en",
        public_widgets: ["streak", "contributions", "opensource"],
      });

      expect(mockUpdate).toHaveBeenCalledWith({
        is_public: false,
        public_since: null,
        pinned_repos: ["test-user/repo-2", "test-user/repo-3"],
      });
    });

    it("accepts the open-source visibility preference and removes unknown keys", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          public_widgets: ["streak", "opensource", "unknown"],
        }),
      });

      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect((await res.json()).public_widgets).toEqual([
        "streak",
        "opensource",
      ]);
      expect(mockUpdate).toHaveBeenCalledWith({
        public_widgets: ["streak", "opensource"],
      });
    });

    it("returns has_wakatime_key as true after saving a new key", async () => {
      const settingsRow = (await mockSingle.getMockImplementation()?.()) as
        { data: Record<string, unknown> } | undefined;

      mockSingle.mockResolvedValue({
        data: {
          ...(settingsRow?.data ?? {}),
          wakatime_api_key_encrypted: null,
          wakatime_api_key_iv: null,
        },
        error: null,
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          wakatime_api_key: "test-wakatime-key",
        }),
      });

      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(mockUpdate).toHaveBeenCalledWith({
        wakatime_api_key_encrypted: "encrypted-val",
        wakatime_api_key_iv: "iv-val",
      });
      expect((await res.json()).has_wakatime_key).toBe(true);
    });

    it("returns has_wakatime_key as false after clearing the key", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          wakatime_api_key: "",
        }),
      });

      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(mockUpdate).toHaveBeenCalledWith({
        wakatime_api_key_encrypted: null,
        wakatime_api_key_iv: null,
      });
      expect((await res.json()).has_wakatime_key).toBe(false);
    });

    it.each([
      ["encrypted-key", null],
      [null, "iv"],
    ])(
      "returns has_wakatime_key as false for incomplete stored credentials (%s, %s)",
      async (encrypted, iv) => {
        const settingsRow = (await mockSingle.getMockImplementation()?.()) as
          { data: Record<string, unknown> } | undefined;

        mockSingle.mockResolvedValue({
          data: {
            ...(settingsRow?.data ?? {}),
            wakatime_api_key_encrypted: encrypted,
            wakatime_api_key_iv: iv,
          },
          error: null,
        });

        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({}),
        });

        const res = await PATCH(req);

        expect(res.status).toBe(200);
        expect((await res.json()).has_wakatime_key).toBe(false);
        expect(mockUpdate).not.toHaveBeenCalled();
      }
    );

    it("echoes cleared fields as null instead of the pre-update value", async () => {
      // Regression: `updates.x ?? stored.x` echoed the stale value for cleared fields.
      mockSingle.mockResolvedValue({
        data: {
          id: "user-uuid-123",
          github_login: "test-user",
          is_public: true,
          public_since: "2026-01-01T00:00:00.000Z",
          show_weekly_goals: false,
          leaderboard_opt_in: true,
          pinned_repos: [],
          wakatime_api_key_encrypted: "encrypted-key",
          wakatime_api_key_iv: "iv",
          weekly_digest_opt_in: false,
          discord_webhook_url: "https://discord.com/api/webhooks/stale",
          webhook_url: "https://example.com/stale-hook",
          timezone: "UTC",
          preferred_locale: "en",
        },
        error: null,
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({
          is_public: false,
          webhook_url: null,
          discord_webhook_url: null,
        }),
      });
      const res = await PATCH(req);
      expect(res.status).toBe(200);

      expect(await res.json()).toMatchObject({
        is_public: false,
        public_since: null,
        webhook_url: null,
        discord_webhook_url: null,
      });

      expect(mockUpdate).toHaveBeenCalledWith({
        is_public: false,
        public_since: null,
        webhook_url: null,
        discord_webhook_url: null,
      });
    });

    it("sets public_since when leaderboard_opt_in makes a private profile public", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-24T12:00:00.000Z"));
      try {
        mockSingle.mockResolvedValue({
          data: {
            id: "user-uuid-123",
            github_login: "test-user",
            is_public: false,
            public_since: null,
            show_weekly_goals: false,
            leaderboard_opt_in: false,
            pinned_repos: ["repo-1"],
            wakatime_api_key_encrypted: "encrypted-key",
            wakatime_api_key_iv: "iv",
            weekly_digest_opt_in: false,
            discord_webhook_url: null,
            timezone: "UTC",
            preferred_locale: "en",
          },
          error: null,
        });

        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ leaderboard_opt_in: true }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
          leaderboard_opt_in: true,
          is_public: true,
          public_since: "2026-12-24T12:00:00.000Z",
        });
        expect(mockUpdate).toHaveBeenCalledWith({
          leaderboard_opt_in: true,
          is_public: true,
          public_since: "2026-12-24T12:00:00.000Z",
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it("preserves an existing public_since timestamp when already public and opting into leaderboard", async () => {
      const existingSince = "2026-01-15T08:30:00.000Z";
      mockSingle.mockResolvedValue({
        data: {
          id: "user-uuid-123",
          github_login: "test-user",
          is_public: true,
          public_since: existingSince,
          show_weekly_goals: false,
          leaderboard_opt_in: false,
          pinned_repos: ["repo-1"],
          wakatime_api_key_encrypted: "encrypted-key",
          wakatime_api_key_iv: "iv",
          weekly_digest_opt_in: false,
          discord_webhook_url: null,
          timezone: "UTC",
          preferred_locale: "en",
        },
        error: null,
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ leaderboard_opt_in: true }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        leaderboard_opt_in: true,
        is_public: true,
        public_since: existingSince,
      });
      expect(mockUpdate).toHaveBeenCalledWith({
        leaderboard_opt_in: true,
        is_public: true,
      });
    });

    it("keeps profile public with a valid public_since when is_public is false and leaderboard_opt_in is true for a private profile", async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date("2026-12-24T12:30:00.000Z"));
      try {
        mockSingle.mockResolvedValue({
          data: {
            id: "user-uuid-123",
            github_login: "test-user",
            is_public: false,
            public_since: null,
            show_weekly_goals: false,
            leaderboard_opt_in: false,
            pinned_repos: ["repo-1"],
            wakatime_api_key_encrypted: "encrypted-key",
            wakatime_api_key_iv: "iv",
            weekly_digest_opt_in: false,
            discord_webhook_url: null,
            timezone: "UTC",
            preferred_locale: "en",
          },
          error: null,
        });

        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ is_public: false, leaderboard_opt_in: true }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({
          is_public: true,
          leaderboard_opt_in: true,
          public_since: "2026-12-24T12:30:00.000Z",
        });
        expect(mockUpdate).toHaveBeenCalledWith({
          is_public: true,
          public_since: "2026-12-24T12:30:00.000Z",
          leaderboard_opt_in: true,
        });
      } finally {
        vi.useRealTimers();
      }
    });

    it("keeps profile public and preserves existing public_since when is_public is false and leaderboard_opt_in is true for an already public profile", async () => {
      const existingSince = "2026-01-15T08:30:00.000Z";
      mockSingle.mockResolvedValue({
        data: {
          id: "user-uuid-123",
          github_login: "test-user",
          is_public: true,
          public_since: existingSince,
          show_weekly_goals: false,
          leaderboard_opt_in: false,
          pinned_repos: ["repo-1"],
          wakatime_api_key_encrypted: "encrypted-key",
          wakatime_api_key_iv: "iv",
          weekly_digest_opt_in: false,
          discord_webhook_url: null,
          timezone: "UTC",
          preferred_locale: "en",
        },
        error: null,
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ is_public: false, leaderboard_opt_in: true }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        is_public: true,
        leaderboard_opt_in: true,
        public_since: existingSince,
      });
      expect(mockUpdate).toHaveBeenCalledWith({
        is_public: true,
        public_since: existingSince,
        leaderboard_opt_in: true,
      });
    });

    it("clears public_since when is_public is set to false independently", async () => {
      mockSingle.mockResolvedValue({
        data: {
          id: "user-uuid-123",
          github_login: "test-user",
          is_public: true,
          public_since: "2026-01-15T08:30:00.000Z",
          show_weekly_goals: false,
          leaderboard_opt_in: false,
          pinned_repos: ["repo-1"],
          wakatime_api_key_encrypted: "encrypted-key",
          wakatime_api_key_iv: "iv",
          weekly_digest_opt_in: false,
          discord_webhook_url: null,
          timezone: "UTC",
          preferred_locale: "en",
        },
        error: null,
      });

      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ is_public: false }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        is_public: false,
        public_since: null,
      });
      expect(mockUpdate).toHaveBeenCalledWith({
        is_public: false,
        public_since: null,
      });
    });

    it("persists preferred locale and sets the locale cookie", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ preferred_locale: "es" }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({ preferred_locale: "es" });
      expect(res.headers.get("set-cookie")).toContain("devtrack-locale=es");
      expect(mockUpdate).toHaveBeenCalledWith({ preferred_locale: "es" });
    });

    it("persists pt-BR and sets the locale cookie", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ preferred_locale: "pt-BR" }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(res.headers.get("set-cookie")).toContain("devtrack-locale=pt-BR");
      expect(mockUpdate).toHaveBeenCalledWith({ preferred_locale: "pt-BR" });
    });

    it("rejects unsupported locales", async () => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ preferred_locale: "fr" }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: "Unsupported locale" });
    });

    it.each([
      "https://discord.com/api/webhooks/123456789/abc-DEF_123",
      "https://discordapp.com/api/webhooks/123456789/abc-DEF_123",
      "https://canary.discord.com/api/webhooks/123456789/abc-DEF_123",
      "https://ptb.discord.com/api/webhooks/123456789/abc-DEF_123",
    ])("accepts valid Discord webhook URL %s", async (webhookUrl) => {
      const req = new NextRequest("http://localhost/api/user/settings", {
        method: "PATCH",
        body: JSON.stringify({ discord_webhook_url: webhookUrl }),
      });
      const res = await PATCH(req);

      expect(res.status).toBe(200);
      expect(await res.json()).toMatchObject({
        discord_webhook_url: webhookUrl,
      });
      expect(mockUpdate).toHaveBeenCalledWith({
        discord_webhook_url: webhookUrl,
      });
    });

    it.each([null, ""])(
      "clears discord_webhook_url when given %j",
      async (value) => {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ discord_webhook_url: value }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ discord_webhook_url: null });
        expect(mockUpdate).toHaveBeenCalledWith({ discord_webhook_url: null });
      }
    );

    it.each([
      "https://example.com/hook",
      "https://evil.discord.com/api/webhooks/123456/token",
      "https://canary.ptb.discord.com/api/webhooks/123456/token",
      "https://discord.com/api/webhooks/123456/token/",
      "https://discord.com/api/webhooks/123456/token?wait=true",
      "https://discord.com/api/webhooks/abc/token",
      "http://discord.com/api/webhooks/123456/token",
      "not-a-url",
      123,
      true,
      { url: "https://discord.com/api/webhooks/123456/token" },
      [],
    ])(
      "rejects invalid discord_webhook_url %j before updating the database",
      async (value) => {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ discord_webhook_url: value }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
          error: "Invalid Discord Webhook URL",
        });
        expect(mockUpdate).not.toHaveBeenCalled();
      }
    );

    it.each([
      "not-a-date",
      "2027-02-29T10:00:00Z",
      "2027-01-01",
      "2027-01-01T10:00:00",
      "2027-01-01T10:00:00+25:00",
      42,
      false,
      {},
    ])(
      "rejects invalid discord_muted_until %j before saving any settings",
      async (value) => {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({
            discord_muted_until: value,
            show_weekly_goals: true,
          }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({
          error: "Invalid Discord mute timestamp",
        });
        expect(mockUpdate).not.toHaveBeenCalled();
        expect(mockCacheDelete).not.toHaveBeenCalled();
      }
    );

    it.each(["2028-02-29T10:00:00.000Z", "2027-01-01T10:00:00+05:30", null])(
      "saves discord_muted_until %j",
      async (value) => {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ discord_muted_until: value }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(200);
        expect(mockUpdate).toHaveBeenCalledWith({ discord_muted_until: value });
        expect(await res.json()).toMatchObject({ discord_muted_until: value });
      }
    );

    it.each(["UTC", "Asia/Kolkata"])(
      "accepts valid IANA timezone %j",
      async (timezone) => {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ timezone }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(200);
        expect(await res.json()).toMatchObject({ timezone });
        expect(mockUpdate).toHaveBeenCalledWith({ timezone });
      }
    );

    it.each(["Mars/Olympus", "", "   "])(
      "rejects invalid timezone %j before updating the database",
      async (timezone) => {
        const req = new NextRequest("http://localhost/api/user/settings", {
          method: "PATCH",
          body: JSON.stringify({ timezone }),
        });
        const res = await PATCH(req);

        expect(res.status).toBe(400);
        expect(await res.json()).toEqual({ error: "Invalid timezone" });
        expect(mockUpdate).not.toHaveBeenCalled();
      }
    );
  });
});
