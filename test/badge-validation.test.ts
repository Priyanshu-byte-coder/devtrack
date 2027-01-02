import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isValidGitHubUsername } from "@/lib/badge-validation";

const mocks = vi.hoisted(() => ({
  createClient: vi.fn(),
  from: vi.fn(),
  select: vi.fn(),
  ilike: vi.fn(),
  maybeSingle: vi.fn(),
}));

vi.mock("@supabase/supabase-js", () => ({
  createClient: mocks.createClient,
}));

describe("isValidGitHubUsername", () => {
  it("accepts valid usernames", () => {
    expect(isValidGitHubUsername("octocat")).toBe(true);
    expect(isValidGitHubUsername("Bhavy12-cell")).toBe(true);
    expect(isValidGitHubUsername("a")).toBe(true);
    expect(isValidGitHubUsername("a-b")).toBe(true);
  });

  it("rejects usernames starting with hyphen", () => {
    expect(isValidGitHubUsername("-octocat")).toBe(false);
  });

  it("rejects usernames ending with hyphen", () => {
    expect(isValidGitHubUsername("octocat-")).toBe(false);
  });

  it("rejects usernames with consecutive hyphens", () => {
    expect(isValidGitHubUsername("octo--cat")).toBe(false);
    expect(isValidGitHubUsername("a---b")).toBe(false);
  });

  it("rejects usernames longer than 39 chars", () => {
    expect(isValidGitHubUsername("a".repeat(40))).toBe(false);
  });

  it("rejects empty string", () => {
    expect(isValidGitHubUsername("")).toBe(false);
  });

  it("rejects XSS payloads", () => {
    expect(isValidGitHubUsername("<script>alert(1)</script>")).toBe(false);
  });

  it("rejects query injection attempts", () => {
    expect(isValidGitHubUsername("octocat+OR+author:admin")).toBe(false);
  });

  it("rejects spaces", () => {
    expect(isValidGitHubUsername("hello world")).toBe(false);
  });

  it("rejects special characters", () => {
    expect(isValidGitHubUsername("user@name")).toBe(false);
    expect(isValidGitHubUsername("user/name")).toBe(false);
  });
});

describe("isRegisteredDevTrackUser", () => {
  const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const savedServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const savedAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  function restoreEnvVar(name: string, value: string | undefined) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.ilike.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.select.mockReturnValue({ ilike: mocks.ilike });
    mocks.from.mockReturnValue({ select: mocks.select });
    mocks.createClient.mockReturnValue({ from: mocks.from });
  });

  afterEach(() => {
    restoreEnvVar("NEXT_PUBLIC_SUPABASE_URL", savedUrl);
    restoreEnvVar("SUPABASE_SERVICE_ROLE_KEY", savedServiceKey);
    restoreEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY", savedAnonKey);
    vi.restoreAllMocks();
  });

  it("returns true (fail-open) when NEXT_PUBLIC_SUPABASE_URL is missing", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;

    const { isRegisteredDevTrackUser } = await import("@/lib/badge-validation");
    await expect(isRegisteredDevTrackUser("octocat")).resolves.toBe(true);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("returns true (fail-open) when both Supabase keys are missing", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    const { isRegisteredDevTrackUser } = await import("@/lib/badge-validation");
    await expect(isRegisteredDevTrackUser("octocat")).resolves.toBe(true);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("falls back to NEXT_PUBLIC_SUPABASE_ANON_KEY when service key is missing", async () => {
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "test-anon-key";
    mocks.maybeSingle.mockResolvedValue({
      data: { github_login: "octocat" },
      error: null,
    });

    const { isRegisteredDevTrackUser } = await import("@/lib/badge-validation");
    await expect(isRegisteredDevTrackUser("octocat")).resolves.toBe(true);
    expect(mocks.createClient).toHaveBeenCalledWith(
      "https://example.supabase.co",
      "test-anon-key"
    );
  });

  it("returns true when a matching user exists and queries .ilike() with github_login", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { github_login: "OctoCat" },
      error: null,
    });

    const { isRegisteredDevTrackUser } = await import("@/lib/badge-validation");
    await expect(isRegisteredDevTrackUser("octocat")).resolves.toBe(true);

    expect(mocks.from).toHaveBeenCalledWith("users");
    expect(mocks.select).toHaveBeenCalledWith("github_login");
    expect(mocks.ilike).toHaveBeenCalledWith("github_login", "octocat");
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(1);
  });

  it("reuses the cached Supabase client across calls", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { github_login: "octocat" },
      error: null,
    });

    const { isRegisteredDevTrackUser } = await import("@/lib/badge-validation");
    await expect(isRegisteredDevTrackUser("octocat")).resolves.toBe(true);
    await expect(isRegisteredDevTrackUser("octocat")).resolves.toBe(true);

    expect(mocks.createClient).toHaveBeenCalledTimes(1);
    expect(mocks.maybeSingle).toHaveBeenCalledTimes(2);
  });

  it("returns false when no matching user row exists (data is null)", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    const { isRegisteredDevTrackUser } = await import("@/lib/badge-validation");
    await expect(isRegisteredDevTrackUser("unknown-user")).resolves.toBe(false);
    expect(mocks.ilike).toHaveBeenCalledWith("github_login", "unknown-user");
  });

  it("returns true (fail-open) when the Supabase query returns an error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.maybeSingle.mockResolvedValue({
      data: null,
      error: { message: "connection refused" },
    });

    const { isRegisteredDevTrackUser } = await import("@/lib/badge-validation");
    await expect(isRegisteredDevTrackUser("octocat")).resolves.toBe(true);
    expect(errorSpy).toHaveBeenCalledWith(
      "[badge-validation] Supabase lookup error:",
      "connection refused"
    );
  });
});

describe("isPublicBadgeWidgetEnabled", () => {
  const savedUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const savedServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const savedAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  function restoreEnvVar(name: string, value: string | undefined) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }

  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();

    process.env.NEXT_PUBLIC_SUPABASE_URL = "https://example.supabase.co";
    process.env.SUPABASE_SERVICE_ROLE_KEY = "test-service-key";
    delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });
    mocks.ilike.mockReturnValue({ maybeSingle: mocks.maybeSingle });
    mocks.select.mockReturnValue({ ilike: mocks.ilike });
    mocks.from.mockReturnValue({ select: mocks.select });
    mocks.createClient.mockReturnValue({ from: mocks.from });
  });

  afterEach(() => {
    restoreEnvVar("NEXT_PUBLIC_SUPABASE_URL", savedUrl);
    restoreEnvVar("SUPABASE_SERVICE_ROLE_KEY", savedServiceKey);
    restoreEnvVar("NEXT_PUBLIC_SUPABASE_ANON_KEY", savedAnonKey);
    vi.restoreAllMocks();
  });

  it("returns true when Supabase is not configured", async () => {
    delete process.env.NEXT_PUBLIC_SUPABASE_URL;

    const { isPublicBadgeWidgetEnabled } =
      await import("@/lib/badge-validation");
    await expect(
      isPublicBadgeWidgetEnabled("octocat", "contributions")
    ).resolves.toBe(true);
    expect(mocks.createClient).not.toHaveBeenCalled();
  });

  it("returns true for a public profile with the widget enabled", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { is_public: true, public_widgets: ["streak", "contributions"] },
      error: null,
    });

    const { isPublicBadgeWidgetEnabled } =
      await import("@/lib/badge-validation");
    await expect(
      isPublicBadgeWidgetEnabled("octocat", "contributions")
    ).resolves.toBe(true);
    await expect(isPublicBadgeWidgetEnabled("octocat", "streak")).resolves.toBe(
      true
    );

    expect(mocks.from).toHaveBeenCalledWith("users");
    expect(mocks.select).toHaveBeenCalledWith("is_public, public_widgets");
    expect(mocks.ilike).toHaveBeenCalledWith("github_login", "octocat");
  });

  it("returns true for a public profile when public_widgets is null", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { is_public: true, public_widgets: null },
      error: null,
    });

    const { isPublicBadgeWidgetEnabled } =
      await import("@/lib/badge-validation");
    await expect(isPublicBadgeWidgetEnabled("octocat", "streak")).resolves.toBe(
      true
    );
  });

  it("returns false when no user row exists", async () => {
    mocks.maybeSingle.mockResolvedValue({ data: null, error: null });

    const { isPublicBadgeWidgetEnabled } =
      await import("@/lib/badge-validation");
    await expect(
      isPublicBadgeWidgetEnabled("ghost", "contributions")
    ).resolves.toBe(false);
  });

  it.each([false, null, undefined])(
    "returns false when is_public is %s",
    async (isPublic) => {
      mocks.maybeSingle.mockResolvedValue({
        data: {
          is_public: isPublic,
          public_widgets: ["streak", "contributions"],
        },
        error: null,
      });

      const { isPublicBadgeWidgetEnabled } =
        await import("@/lib/badge-validation");
      await expect(
        isPublicBadgeWidgetEnabled("octocat", "contributions")
      ).resolves.toBe(false);
    }
  );

  it("returns false when the requested widget is excluded from public_widgets", async () => {
    mocks.maybeSingle.mockResolvedValue({
      data: { is_public: true, public_widgets: ["opensource"] },
      error: null,
    });

    const { isPublicBadgeWidgetEnabled } =
      await import("@/lib/badge-validation");
    await expect(
      isPublicBadgeWidgetEnabled("octocat", "contributions")
    ).resolves.toBe(false);
    await expect(isPublicBadgeWidgetEnabled("octocat", "streak")).resolves.toBe(
      false
    );
  });

  it("throws (fail-closed) when the Supabase query returns an error", async () => {
    const errorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.maybeSingle.mockResolvedValue({
      data: null,
      error: { message: "connection refused" },
    });

    const { isPublicBadgeWidgetEnabled } =
      await import("@/lib/badge-validation");
    await expect(
      isPublicBadgeWidgetEnabled("octocat", "contributions")
    ).rejects.toThrow("Badge visibility lookup failed: connection refused");
    expect(errorSpy).toHaveBeenCalledWith(
      "[badge-validation] Supabase visibility error:",
      "connection refused"
    );
  });
});
