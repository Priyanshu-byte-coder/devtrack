import { expect, test, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// ADMIN_GITHUB_IDS in playwright.config.mjs.
const ADMIN = { githubId: "99100", githubLogin: "admin-user" };
const PLAYER = { githubId: "99001", githubLogin: "playwright-user" };

async function signIn(
  page: Page,
  baseURL: string | undefined,
  who: typeof ADMIN
) {
  const value = await encode({
    secret:
      process.env.NEXTAUTH_SECRET ??
      "test-nextauth-secret-for-playwright-tests",
    token: { ...who, sub: who.githubId, accessToken: "mock-access-token" },
    maxAge: 3600,
  });
  await page.context().addCookies([
    {
      name: "next-auth.session-token",
      value,
      url: baseURL ?? "http://127.0.0.1:3002",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

test("only admins can open the panel", async ({ page, baseURL }) => {
  await page.goto("/admin/players");
  await expect(page).toHaveURL(/\/$/);

  await signIn(page, baseURL, PLAYER);
  for (const path of ["/admin", "/admin/players", "/api/admin/export"])
    expect((await page.request.get(path)).status(), path).toBe(404);
  const hide = await page.request.post("/api/admin/players/demo-9/hide", {
    data: { reason: "Not an admin" },
  });
  expect(hide.status()).toBe(404);

  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin");
  await expect(
    page.getByRole("heading", { level: 1, name: "Overview" })
  ).toBeVisible();
});

test("filters live in the URL", async ({ page, baseURL }) => {
  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin/players");
  const rows = page.locator("tbody tr");
  await expect(rows).toHaveCount(50);

  await page.keyboard.press("/");
  await page.keyboard.type("asha");
  await expect(page).toHaveURL(/q=asha/);
  await expect(rows).toHaveCount(3);

  await page.getByRole("link", { name: "Add tier filter: legend" }).click();
  await expect(page).toHaveURL(/tier=legend/);
  await expect(rows).toHaveCount(1);

  await page.goBack();
  await expect(rows).toHaveCount(3);
  await page.getByRole("link", { name: "Remove filter Username" }).click();
  await expect(rows).toHaveCount(50);
  await expect(page.getByRole("searchbox")).toHaveValue("");

  await page.locator(".adm-more summary").click();
  await page.getByLabel("Score, minimum").fill("969");
  await page.getByRole("button", { name: "Apply ranges" }).click();
  await expect(rows).toHaveCount(2);

  await page.getByRole("link", { name: "Flagged", exact: true }).click();
  await expect(rows).toHaveCount(3);
});

test("a hidden player can be restored, and both are logged", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin/players/demo-12");
  await page.getByRole("button", { name: /^Hide from leaderboard/ }).click();
  const dialog = page.getByRole("dialog", { name: /^Hide / });
  await dialog.getByLabel("Reason").fill("Checking the panel");
  await dialog.getByRole("button", { name: "Hide from leaderboard" }).click();
  await expect(page.getByText("Hidden since")).toBeVisible();

  await page.getByRole("button", { name: /^Restore to leaderboard/ }).click();
  const restore = page.getByRole("dialog", { name: /^Restore / });
  await restore.getByLabel("Reason").fill("Panel works");
  await restore.getByRole("button", { name: "Restore to" }).click();
  await expect(page.getByText("Hidden since")).toHaveCount(0);
  await expect(page.locator(".adm-head")).toContainText("Listed");

  await page.goto("/admin/log");
  await expect(
    page.getByRole("row").filter({ hasText: "Panel works" }).first()
  ).toContainText("Restored");
});
