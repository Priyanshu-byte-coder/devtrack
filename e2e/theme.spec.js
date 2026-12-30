import { expect, test } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { installDashboardApiMocks } from "./helpers/dashboard-mocks.js";

const authSecret =
  process.env.NEXTAUTH_SECRET || "test-nextauth-secret-for-playwright-tests";

test.beforeEach(async ({ page }) => {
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

  await page.route("**/api/auth/session**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({
        user: { name: "Playwright User", email: "playwright@example.com" },
        githubLogin: "playwright-user",
        githubId: "12345",
        expires: "2099-01-01T00:00:00.000Z",
      }),
    });
  });

  await page.route("**/api/user/settings", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ is_public: true }),
    });
  });

  await page.route("**/api/notifications**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ notifications: [], unreadCount: 0 }),
    });
  });

  await page.route("**/api/goals**", async (route) => {
    await route.fulfill({
      contentType: "application/json",
      body: JSON.stringify({ goals: [] }),
    });
  });

  await installDashboardApiMocks(page);
});

/** The site is dark only: a theme saved before that no longer counts. */
async function expectDark(page) {
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", "arcade");
  await expect(html).toHaveClass(/\bdark\b/);
  await expect(page.getByRole("button", { name: /theme/i })).toHaveCount(0);
}

test.describe("with a light theme saved in the browser", () => {
  test.use({ colorScheme: "light" });

  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "daylight"));
  });

  test("the dashboard is dark, and Alt+T changes nothing", async ({ page }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#dashboard-main")).toBeVisible({
      timeout: 30_000,
    });
    await expectDark(page);

    await page.keyboard.press("Alt+T");
    await expectDark(page);
  });

  test("public pages are dark for signed-out visitors", async ({ page }) => {
    await page.context().clearCookies();
    await page.route("**/api/auth/session**", async (route) => {
      await route.fulfill({ contentType: "application/json", body: "{}" });
    });

    await page.goto("/u/no-such-user-for-e2e-test", { waitUntil: "load" });
    await expectDark(page);
  });
});
