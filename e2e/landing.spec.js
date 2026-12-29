import { expect, test } from "@playwright/test";

test("[Landing E2E] page renders GitHub sign-in entrypoint", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign in with GitHub" }).first()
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
    page.getByRole("link", { name: "Sign in with GitHub" }).first()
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

test("[Landing E2E] the top ten links to the players and the full board", async ({
  page,
}) => {
  await page.goto("/");
  const towers = page.getByRole("region", { name: "The top ten" });
  await expect(towers.getByRole("link", { name: /1st place/ })).toHaveAttribute(
    "href",
    "/u/playwright-user"
  );
  await expect(towers.getByRole("link", { name: /See all/ })).toHaveAttribute(
    "href",
    "/leaderboard"
  );
});

test("[Landing E2E] looking up a developer opens their profile", async ({
  page,
}) => {
  await page.goto("/");
  const lookup = page
    .getByRole("search")
    .filter({ has: page.getByLabel("Look up any developer") });
  await lookup.getByLabel("Look up any developer").fill("@Playwright-Guest");
  await lookup.getByRole("button", { name: "Go" }).click();
  // The profile route may compile on first visit in dev.
  await expect(page).toHaveURL(/\/u\/playwright-guest$/, { timeout: 15_000 });
});

test("[Landing E2E] lookup rejects invalid usernames", async ({ page }) => {
  await page.goto("/");
  const lookup = page
    .getByRole("search")
    .filter({ has: page.getByLabel("Look up any developer") });
  await lookup.getByLabel("Look up any developer").fill("not a user!");
  await lookup.getByRole("button", { name: "Go" }).click();
  await expect(lookup.getByRole("alert")).toHaveText(/valid GitHub username/);
  await expect(page).toHaveURL(/\/$/);
});

const search = (page) =>
  page
    .getByRole("search")
    .filter({ has: page.getByRole("button", { name: "Find my building" }) });

test("[Landing E2E] the city finds a player's building", async ({ page }) => {
  await page.goto("/");
  await expect(
    page.getByRole("img", { name: /developers as a city/ })
  ).toBeVisible();
  await search(page).getByLabel("GitHub username").fill("@Octocat");
  await search(page).getByRole("button").click();
  await expect(page.getByText("@octocat is 2 of 5.")).toBeVisible();
});

test("[Landing E2E] the city shows where any developer would rank", async ({
  page,
}) => {
  await page.goto("/");
  await search(page).getByLabel("GitHub username").fill("playwright-guest");
  await search(page).getByRole("button").click();
  await expect(
    page.getByText(/@playwright-guest would be about \d+ of \d+\./)
  ).toBeVisible({ timeout: 15_000 });
  await expect(
    page.getByRole("link", { name: "Open their profile" })
  ).toHaveAttribute("href", "/u/playwright-guest");
});

test("[Landing E2E] the city explains unknown players", async ({ page }) => {
  await page.goto("/");
  await search(page).getByLabel("GitHub username").fill("nobody-here-12345");
  await search(page).getByRole("button").click();
  await expect(page.getByText(/No public GitHub user/)).toBeVisible({
    timeout: 15_000,
  });
});

test("[Landing E2E] features and FAQ sections are present", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page
      .locator("#features")
      .getByRole("heading", { name: /everything in one dashboard/i })
  ).toBeVisible();
  const faq = page.getByRole("heading", {
    name: "How is the DevTrack score calculated?",
  });
  await faq.click();
  await expect(page.getByText(/blends four signals/)).toBeVisible();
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
