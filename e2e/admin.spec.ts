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
  for (const path of [
    "/admin",
    "/admin/players",
    "/admin/insights",
    "/admin/places",
    "/admin/compare",
    "/api/admin/export",
    "/api/admin/export/places",
  ])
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

  // Keys pressed before the page is ready go nowhere.
  await expect(async () => {
    await page.keyboard.press("/");
    await expect(page.getByRole("searchbox")).toBeFocused({ timeout: 500 });
  }).toPass();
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
  await expect(page.getByLabel("Search by GitHub username")).toHaveValue("");

  await page.locator("summary", { hasText: "More filters" }).click();
  await page.getByLabel("Score, minimum").fill("969");
  await page.getByRole("button", { name: "Apply filters" }).click();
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

test("places narrow down, and graphs and tables lead to players", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin/players");
  await page.locator("summary", { hasText: "Any country" }).click();
  await page.getByRole("checkbox", { name: /^India/ }).check();
  await expect(page).toHaveURL(/country=IN/);
  await page.keyboard.press("Escape");
  await page
    .getByRole("combobox", { name: "State" })
    .selectOption({ label: "Gujarat (17)" });
  await expect(page).toHaveURL(/region=Gujarat/);
  await expect(page.locator("tbody tr")).toHaveCount(17);
  // Both spellings of the college.
  await page
    .getByRole("combobox", { name: "College" })
    .fill("Nirma University");
  await expect(page).toHaveURL(/college=nirma/);
  await expect(page.locator("tbody tr")).toHaveCount(11);

  await page.goto("/admin/insights");
  await page.getByRole("button", { name: "Show table: Scores" }).click();
  await page.getByRole("link", { name: "900+" }).click();
  await expect(page).toHaveURL(/score_min=900/);
  await expect(page.locator("tbody tr")).toHaveCount(6);

  await page.goto("/admin/places?kind=college");
  await page.getByRole("link", { name: "IIT Bombay" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(5);
});

test("several players can be hidden, restored and compared", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin/players?q=quinn");
  const selection = page.getByRole("region", { name: "Selection" });
  const select = async () => {
    const boxes = page.getByLabel(/^Select quinn/);
    await expect(boxes).toHaveCount(3);
    for (const box of await boxes.all()) await box.check();
    await expect(selection).toContainText("3 selected");
  };
  for (const [verb, status] of [
    ["Hide", "Hidden"],
    ["Restore", "Listed"],
  ]) {
    await select();
    await selection
      .getByRole("button", { name: new RegExp(`^${verb}`) })
      .click();
    const dialog = page.getByRole("dialog", { name: `${verb} 3 players?` });
    await expect(dialog).toContainText("quinn_dev");
    await dialog.getByLabel("Reason").fill("Checking bulk changes");
    await dialog.getByRole("button", { name: `${verb} 3 players` }).click();
    await expect(
      page.locator("tbody").getByText(status, { exact: true })
    ).toHaveCount(3);
    await expect(selection).toHaveCount(0);
  }

  await select();
  await selection.getByRole("link", { name: "Compare" }).click();
  await expect(page.getByRole("columnheader")).toHaveCount(3);
  await page.getByLabel("GitHub username to add").fill("asha_dev");
  await page.getByRole("button", { name: "Add player" }).click();
  await expect(page.getByRole("columnheader")).toHaveCount(4);
});

test("a checked player leaves the review list, and a view can be saved", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL, ADMIN);
  await page.goto("/admin/review");
  const cards = page.locator(".adm-review > li");
  await expect(cards.first()).toBeVisible();
  const before = await cards.count();
  await cards
    .first()
    .getByRole("button", { name: /^Mark as checked/ })
    .click();
  const dialog = page.getByRole("dialog", { name: /as checked/ });
  await dialog.getByLabel("Note").fill("Known maintainer");
  await dialog.getByRole("button", { name: "Mark as checked" }).click();
  await expect(cards).toHaveCount(before - 1);
  await page.getByRole("link", { name: "Checked", exact: true }).click();
  await page.getByRole("button", { name: /^Put back on review/ }).click();
  await expect(page.getByText("No one is marked as checked.")).toBeVisible();

  await page.goto("/admin/players?country=DE&cols=rank,city");
  await page.locator("summary", { hasText: "Save view" }).click();
  await page.getByLabel("Name, for all admins to see").fill("Germany");
  await page.getByRole("button", { name: "Save view" }).click();
  const tab = page
    .getByRole("navigation", { name: "Quick views" })
    .getByRole("link", { name: "Germany" });
  await expect(tab).toHaveAttribute("aria-current", "page");
  await page.getByRole("button", { name: /^Delete this view/ }).click();
  await page
    .getByRole("dialog", { name: /^Delete the view/ })
    .getByRole("button", { name: "Delete view" })
    .click();
  await expect(tab).toHaveCount(0);
});
