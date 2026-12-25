import { beforeEach, describe, expect, it, vi } from "vitest";

const { getProfileForPage } = vi.hoisted(() => ({
  getProfileForPage: vi.fn(),
}));
vi.mock("@/lib/public-profile-cache", () => ({ getProfileForPage }));

import ProfileLayout from "@/app/u/[username]/(profile)/layout";

const renderLayout = () =>
  ProfileLayout({
    children: "profile",
    params: Promise.resolve({ username: "dev" }),
  });

beforeEach(() => {
  getProfileForPage.mockReset();
});

describe("profile layout", () => {
  it("returns a 404 for a missing profile", async () => {
    getProfileForPage.mockResolvedValue(null);
    await expect(renderLayout()).rejects.toMatchObject({
      digest: "NEXT_HTTP_ERROR_FALLBACK;404",
    });
  });

  it.each(["member", "guest"])("renders the page for a %s", async (kind) => {
    getProfileForPage.mockResolvedValue({ kind, profile: {} });
    await expect(renderLayout()).resolves.toBe("profile");
  });

  it("leaves a failed lookup to the page instead of returning a 404", async () => {
    getProfileForPage.mockRejectedValue(new Error("Database unavailable"));
    await expect(renderLayout()).resolves.toBe("profile");
  });
});
