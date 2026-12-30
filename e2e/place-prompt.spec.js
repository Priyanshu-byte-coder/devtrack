import { expect, test } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { installDashboardApiMocks } from "./helpers/dashboard-mocks.js";

const authSecret =
  process.env.NEXTAUTH_SECRET || "test-nextauth-secret-for-playwright-tests";
const shots = process.env.PLACE_PROMPT_SHOTS;

const EMPTY_PLACE = {
  available: true,
  country: null,
  region: null,
  city: null,
  college: null,
  colleges: [],
  cities: [],
};

async function signIn(page, place) {
  const sessionToken = await encode({
    secret: authSecret,
    token: {
      name: "Playwright User",
      email: "playwright@example.com",
      sub: "12345",
      githubLogin: "playwright-user",
      githubId: "12345",
      accessToken: "test-token",
    },
    maxAge: 60 * 60,
  });
  await page.context().addCookies([
    {
      name: "next-auth.session-token",
      value: sessionToken,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: false,
      expires: Math.floor(Date.now() / 1000) + 60 * 60,
    },
  ]);
  await installDashboardApiMocks(page);
  await page.route("**/api/auth/session**", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        user: { name: "Playwright User", email: "playwright@example.com" },
        githubLogin: "playwright-user",
        githubId: "12345",
        expires: "2099-01-01T00:00:00.000Z",
      }),
    })
  );
  await page.route("**/api/user/settings", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        is_public: true,
        leaderboard_opt_in: true,
        public_since: "2025-01-01T00:00:00.000Z",
        seen_onboarding: true,
      }),
    })
  );
  await page.route("**/api/user/place", (route) =>
    route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ ...EMPTY_PLACE, ...place }),
    })
  );
}

test.describe("place prompt", () => {
  test("shows a place filled from GitHub until 'Looks right'", async ({
    page,
  }) => {
    await signIn(page, {
      country: "IN",
      region: "Gujarat",
      city: "Ahmedabad",
      college: "Nirma University",
      source: "github",
    });
    await page.goto("/dashboard");

    const prompt = page.getByRole("region", { name: "Place leaderboards" });
    await expect(prompt).toContainText(
      "Ahmedabad, Gujarat, India · Nirma University"
    );
    if (shots) await prompt.screenshot({ path: `${shots}/filled.png` });

    await prompt.getByRole("button", { name: "Looks right" }).click();
    await expect(prompt).toBeHidden();
    await page.reload();
    await expect(page.locator("#dashboard-main")).toBeVisible();
    await expect(
      page.getByRole("region", { name: "Place leaderboards" })
    ).toHaveCount(0);
  });

  test("asks a player with no place to set one, and fits a phone", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await signIn(page, {
      source: null,
      suggestion: { country: "IN", region: "Maharashtra", city: "Pune" },
    });
    await page.goto("/dashboard");

    const prompt = page.getByRole("region", { name: "Place leaderboards" });
    await expect(prompt).toContainText("Pune, Maharashtra");
    await expect(
      prompt.getByRole("link", { name: "Set my place" })
    ).toHaveAttribute("href", "/dashboard/settings#settings-leaderboard");
    if (shots) await prompt.screenshot({ path: `${shots}/empty-phone.png` });

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  });

  test("says nothing about a place the player saved", async ({ page }) => {
    await signIn(page, { country: "IN", source: "user" });
    await page.goto("/dashboard");
    await expect(page.locator("#dashboard-main")).toBeVisible();
    await page.waitForTimeout(1000);
    await expect(
      page.getByRole("region", { name: "Place leaderboards" })
    ).toHaveCount(0);
  });
});
