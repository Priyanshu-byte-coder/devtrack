import { expect, test, type Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

// ADMIN_GITHUB_IDS in playwright.config.mjs.
const ADMIN = { githubId: "99100", githubLogin: "admin-user" };
const PLAYER = { githubId: "99001", githubLogin: "playwright-user" };

async function signIn(
  page: Page,
  baseURL: string | undefined,
  who: typeof ADMIN,
  hoursAgo = 0
) {
  const value = await encode({
    secret:
      process.env.NEXTAUTH_SECRET ??
      "test-nextauth-secret-for-playwright-tests",
    token: {
      ...who,
      sub: who.githubId,
      accessToken: "mock-access-token",
      signedInAt: Date.now() - hoursAgo * 3_600_000,
    },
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
  const toSignIn = "/auth/signin?callbackUrl=%2Fadmin%2Fplayers%3Fq%3Dasha";
  await page.goto("/admin/players?q=asha");
  await expect(page).toHaveURL(toSignIn);

  await signIn(page, baseURL, PLAYER);
  for (const path of ["/admin", "/admin/players", "/api/admin/export"])
    expect((await page.request.get(path)).status(), path).toBe(404);
  const hide = await page.request.post("/api/admin/players/demo-9/hide", {
    data: { reason: "Not an admin" },
  });
  expect(hide.status()).toBe(404);

  // An admin who last signed in more than a day ago.
  await signIn(page, baseURL, ADMIN, 25);
  await page.goto("/admin/players?q=asha");
  await expect(page).toHaveURL(toSignIn);
  const stale = await page.request.get("/api/admin/export");
  expect(stale.status()).toBe(401);
  expect(await stale.json()).toMatchObject({ code: "sign_in_again" });
  // Or the sign-in page could still write the old session back.
  await page.goto("about:blank");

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

test("the growth page switches its period in the URL", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin/growth");
  await expect(
    page.getByRole("heading", { level: 1, name: "Growth" })
  ).toBeVisible();
  const sources = (days: number) =>
    page.getByRole("table", { name: `Sign-ups by source, last ${days} days` });
  await expect(sources(30)).toBeVisible();

  await page
    .getByRole("navigation", { name: "Period" })
    .getByRole("link", { name: "7 days" })
    .click();
  await expect(page).toHaveURL(/days=7$/);
  await expect(sources(7)).toBeVisible();
});

test("a link can be created, copied and archived", async ({
  page,
  baseURL,
}) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin/links");

  // Codes can't be used twice, and the demo keeps them between runs.
  const code = `e2e-${Date.now().toString(36)}`;
  const name = `Launch ${code}`;
  await page.getByRole("button", { name: "New link", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "New link" });
  await dialog.getByLabel("Name").fill(name);
  await dialog.getByLabel("Destination").fill("/leaderboard");
  await dialog.getByRole("button", { name: "WhatsApp" }).click();
  await expect(dialog.getByLabel("Source")).toHaveValue("whatsapp");
  await expect(dialog.getByLabel("Medium")).toHaveValue("community");
  await dialog.getByLabel("Campaign").fill("launch");
  await dialog.getByLabel("Short code").fill(code);
  await dialog.getByLabel("Note").fill("Made by a test");
  await dialog.getByRole("button", { name: "Create link" }).click();
  await expect(dialog).toBeHidden();

  const inUse = page
    .getByRole("table", { name: "Links in use" })
    .getByRole("row")
    .filter({ hasText: name });
  await expect(inUse).toContainText("whatsapp / community / launch");
  await inUse.getByRole("button", { name: "Copy short link" }).click();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toMatch(new RegExp(`/go/${code}$`));

  await inUse.getByRole("button", { name: "Archive" }).click();
  await expect(
    page
      .getByRole("table", { name: "Archived links" })
      .getByRole("row")
      .filter({ hasText: name })
  ).toBeVisible();
  await expect(inUse).toHaveCount(0);

  await page.goto("/admin/log");
  await expect(
    page.getByRole("row").filter({ hasText: `/go/${code} to /leaderboard` })
  ).toHaveCount(2);
});
