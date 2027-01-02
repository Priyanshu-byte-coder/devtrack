import { expect, test } from "@playwright/test";

test("[Landing E2E] page renders GitHub sign-in entrypoint", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Sign up with GitHub" }).first()
  ).toHaveAttribute("href", "/auth/signin?callbackUrl=%2Fdashboard");
  await expect(
    page.getByRole("link", { name: /star on github/i }).first()
  ).toHaveAttribute("href", "https://github.com/Priyanshu-byte-coder/devtrack");
});

test("[Landing E2E] dashboard stays protected for unauthenticated users", async ({
  page,
}) => {
  await page.goto("/dashboard");
  await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=%2Fdashboard$/);
  await expect(
    page.getByRole("button", { name: "Sign in with GitHub" })
  ).toBeVisible();
});

test("[Landing E2E] landing has dashboard link", async ({ page }) => {
  await page.goto("/");
  const dashboardLink = page.getByRole("link", {
    name: "Dashboard",
    exact: true,
  });
  await expect(dashboardLink).toHaveAttribute(
    "href",
    "/auth/signin?callbackUrl=%2Fdashboard"
  );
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

test("[Landing E2E] hero lookup opens the public profile", async ({ page }) => {
  await page.goto("/");
  const attack = page
    .getByRole("search")
    .filter({ has: page.getByLabel("GitHub username") });
  await attack.getByLabel("GitHub username").fill("Playwright-Guest");
  await attack.getByRole("button", { name: "See score" }).click();
  // The profile route may compile on first visit in dev.
  await expect(page).toHaveURL(/\/u\/playwright-guest$/, { timeout: 15_000 });
});

test("[Landing E2E] hero lookup rejects invalid usernames", async ({
  page,
}) => {
  await page.goto("/");
  const attack = page
    .getByRole("search")
    .filter({ has: page.getByLabel("GitHub username") });
  await attack.getByLabel("GitHub username").fill("not a user!");
  await attack.getByRole("button", { name: "See score" }).click();
  await expect(attack.getByRole("alert")).toHaveText(/valid GitHub username/);
  await expect(page).toHaveURL(/\/$/);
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
    page.getByText(/DevTrack. Open source, MIT License/i)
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
test("[Landing E2E] hero lookup clears validation error after correction", async ({
  page,
}) => {
  await page.goto("/");

  const attack = page
    .getByRole("search")
    .filter({ has: page.getByLabel("GitHub username") });

  const input = attack.getByLabel("GitHub username");
  const error = attack.getByRole("alert");

  await input.fill("bad name");
  await attack.getByRole("button", { name: "See score" }).click();

  await expect(error).toHaveText(/valid GitHub username/);

  await input.fill("octocat");

  await expect(error).toHaveCount(0);
  await expect(input).not.toHaveAttribute("aria-invalid", "true");
  await expect(page).toHaveURL(/\/$/);
});

test("[Landing E2E] duel clears validation error after correcting duplicate usernames", async ({
  page,
}) => {
  await page.goto("/");

  const duel = page.getByRole("form", { name: "Start a duel" });
  const playerOne = duel.getByRole("textbox", { name: /Player one/i });
  const playerTwo = duel.getByRole("textbox", { name: /Player two/i });
  const error = duel.getByRole("alert");

  await playerOne.fill("octocat");
  await playerTwo.fill("octocat");

  await duel.getByRole("button", { name: "Start the duel" }).click();

  await expect(error).toHaveText("Pick two different developers.");

  await playerTwo.fill("torvalds");

  await expect(error).toHaveCount(0);
  await expect(page).toHaveURL(/\/$/);
});
