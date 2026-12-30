import { expect, test } from "@playwright/test";

test("[Landing E2E] page renders GitHub sign-in entrypoint", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign up with GitHub" }).first()
  ).toHaveAttribute(
    "href",
    /\/api\/auth\/signin\/github\?callbackUrl=\/dashboard/
  );
  await expect(
    page.getByRole("link", { name: /star on github/i }).first()
  ).toHaveAttribute("href", "https://github.com/Priyanshu-byte-coder/devtrack");
});

test("[Landing E2E] dashboard stays protected for unauthenticated users", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/$/);
  await expect(
    page.getByRole("link", { name: "Sign up with GitHub" }).first()
  ).toBeVisible();
});

test("[Landing E2E] landing has dashboard link", async ({ page }) => {
  await page.goto("/");
  const dashboardLink = page.getByRole("link", {
    name: "Dashboard",
    exact: true,
  });
  const dashboardButton = page.getByRole("button", {
    name: "Dashboard",
    exact: true,
  });
  await expect(dashboardLink.or(dashboardButton).first()).toBeVisible();
});

test("[Landing E2E] hi-score table links to the top players", async ({
  page,
}) => {
  await page.goto("/");
  const table = page.getByRole("region", { name: "Own the board" });
  await expect(
    table.getByRole("link", { name: /playwright-user/ })
  ).toHaveAttribute("href", "/u/playwright-user");
  await expect(table.getByRole("link", { name: "Full board" })).toHaveAttribute(
    "href",
    "/leaderboard"
  );
});

test("[Leaderboard E2E] looking up a developer opens their profile", async ({
  page,
}) => {
  await page.goto("/leaderboard");
  const lookup = page
    .getByRole("search")
    .filter({ has: page.getByLabel("Look up any developer") });
  await lookup.getByLabel("Look up any developer").fill("@Playwright-Guest");
  await lookup.getByRole("button", { name: "Go" }).click();
  // The profile route may compile on first visit in dev.
  await expect(page).toHaveURL(/\/u\/playwright-guest$/, { timeout: 15_000 });
});

test("[Leaderboard E2E] lookup rejects invalid usernames", async ({ page }) => {
  await page.goto("/leaderboard");
  const lookup = page
    .getByRole("search")
    .filter({ has: page.getByLabel("Look up any developer") });
  await lookup.getByLabel("Look up any developer").fill("not a user!");
  await lookup.getByRole("button", { name: "Go" }).click();
  await expect(lookup.getByRole("alert")).toHaveText(/valid GitHub username/);
  await expect(page).toHaveURL(/\/leaderboard$/);
});

test("[Landing E2E] score attack locks the rank until sign-up", async ({
  page,
}) => {
  await page.goto("/");
  const attack = page
    .getByRole("search")
    .filter({ has: page.getByLabel("GitHub username") });
  await attack.getByLabel("GitHub username").fill("playwright-guest");
  await attack.getByRole("button", { name: "See score" }).click();
  const card = page.getByRole("region", { name: "@playwright-guest's score" });
  await expect(card).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText("Locked");
  await expect(card).not.toContainText(/#\d/);
  await expect(
    card.getByRole("link", { name: /Sign in to see your rank/ })
  ).toHaveAttribute("href", "/claim?login=playwright-guest");
  await card.getByRole("button", { name: "Look up someone else" }).click();
  await expect(attack).toBeVisible();
});

test("[Landing E2E] score attack explains unknown players", async ({
  page,
}) => {
  await page.goto("/");
  const attack = page
    .getByRole("search")
    .filter({ has: page.getByLabel("GitHub username") });
  await attack.getByLabel("GitHub username").fill("nobody-here-12345");
  await attack.getByRole("button", { name: "See score" }).click();
  await expect(attack.getByRole("alert")).toContainText(
    "No public GitHub user",
    { timeout: 15_000 }
  );
});

test("[Landing E2E] features and FAQ sections are present", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.locator("#features").getByRole("heading", { name: /nine free power/i })
  ).toBeVisible();
  const faq = page.getByRole("heading", {
    name: "How is the DevTrack score calculated?",
  });
  await faq.click();
  await expect(
    page.getByText(/blends four signals: consistency/)
  ).toBeVisible();
});

test("[Landing E2E] phone menu lists the pages and closes on Escape", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open navigation menu" }).click();
  const menu = page.getByRole("dialog");
  await expect(menu.getByRole("link", { name: /Leaderboard/ })).toHaveAttribute(
    "href",
    "/leaderboard"
  );
  await expect(menu.getByRole("link", { name: /Duel/ })).toHaveAttribute(
    "href",
    "/compare"
  );
  await page.keyboard.press("Escape");
  await expect(menu).toBeHidden();
});

test("[Landing E2E] landing shows footer", async ({ page }) => {
  await page.goto("/");
  // Check that the global footer is rendered (e.g. looking for the copyright text)
  await expect(
    page.getByText(/DevTrack. Built for open-source contributors/i)
  ).toBeVisible();
});

test("sign-in explains GitHub sign-in and links the terms", async ({
  page,
}) => {
  await page.goto("/auth/signin");
  await expect(
    page.getByRole("heading", { name: "How sign-in works" })
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Terms of Service" }).first()
  ).toHaveAttribute("href", "/terms");
  await page.goto("/terms");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Terms of Service"
  );
});
