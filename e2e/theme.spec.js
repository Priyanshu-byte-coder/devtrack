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

async function expectTheme(page, theme) {
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-theme", theme);
  if (theme === "dark") await expect(html).toHaveClass(/\bdark\b/);
  else await expect(html).not.toHaveClass(/\bdark\b/);
}

const signOut = async (page) => {
  await page.context().clearCookies();
  await page.route("**/api/auth/session**", async (route) => {
    await route.fulfill({ contentType: "application/json", body: "{}" });
  });
};

test("night is the default, whatever the system prefers", async ({ page }) => {
  await signOut(page);
  await page.emulateMedia({ colorScheme: "light" });
  await page.goto("/guides", { waitUntil: "load" });
  await expectTheme(page, "dark");
});

test("the button switches to day, and it stays on other pages", async ({
  page,
}) => {
  await signOut(page);
  await page.goto("/guides", { waitUntil: "load" });
  await page.getByRole("button", { name: "Switch to day" }).click();
  await expectTheme(page, "light");

  await page.goto("/contact", { waitUntil: "load" });
  await expectTheme(page, "light");
  await page.getByRole("button", { name: "Switch to night" }).click();
  await expectTheme(page, "dark");
});

test.describe("with an old light theme saved in the browser", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("theme", "daylight"));
  });

  test("the dashboard opens by day", async ({ page }) => {
    await page.goto("/dashboard", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#dashboard-main")).toBeVisible({
      timeout: 30_000,
    });
    await expectTheme(page, "light");
  });

  test("a missing page opens by day too", async ({ page }) => {
    await signOut(page);
    await page.goto("/u/no-such-user-for-e2e-test", { waitUntil: "load" });
    await expectTheme(page, "light");
  });
});
