import { expect, test } from "@playwright/test";

test("a duel scores two developers round by round", async ({ page }) => {
  await page.goto("/compare/Playwright-User-vs-playwright-guest");

  await expect(page).toHaveURL(
    /\/compare\/playwright-user-vs-playwright-guest$/
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "@playwright-user vs @playwright-guest"
  );
  const result = page.getByRole("region", { name: "Result" });
  await expect(result).toContainText("playwright-user wins");
  // The rounds are lit one by one; the score counts along with them.
  await expect(result).toHaveAttribute("data-done", "");
  // Members' hidden widgets sit their rounds out. Only the visible copy:
  // after the redirect to the lowercase URL, Next can keep the previous
  // render in the DOM, hidden, for a moment.
  await expect(
    page
      .getByText("Pull requests: @playwright-user Hidden")
      .filter({ visible: true })
  ).toHaveCount(1);
  await expect(page.getByRole("link", { name: "Post on X" })).toHaveAttribute(
    "href",
    /^(?:https?:\/\/)?(?:www\.)?x\.com\/intent\/tweet(?:\?.*)?$/
  );
});

test("a duel with an unknown player is a no contest", async ({ page }) => {
  await page.goto("/compare/playwright-user-vs-nobody-here-123");
  await expect(page.getByRole("heading", { name: "No contest" })).toBeVisible();
  // The next try starts right there.
  const form = page.getByRole("form", { name: "Start a duel" });
  await form.getByLabel("Player 1").fill("playwright-user");
  await form.getByLabel("Player 2").fill("playwright-guest");
  await form.getByRole("button", { name: "New duel" }).click();
  await expect(page).toHaveURL(
    /\/compare\/playwright-user-vs-playwright-guest$/
  );
});

test("the compare hub starts a duel", async ({ page }) => {
  await page.goto("/compare");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Duel a friend"
  );
  const form = page.getByRole("form", { name: "Start a duel" });
  await form.getByLabel("Player 1").fill("@playwright-user");
  await form.getByLabel("Player 2").fill("playwright-guest");
  await form.getByRole("button", { name: "Fight" }).click();
  await expect(page).toHaveURL(
    /\/compare\/playwright-user-vs-playwright-guest$/
  );
});

test("GitHub profile links work when starting a duel and a rematch", async ({
  page,
}) => {
  await page.goto("/compare");
  const form = page.getByRole("form", { name: "Start a duel" });
  const left = form.getByLabel("Player 1");
  const right = form.getByLabel("Player 2");

  await left.fill("https://github.com/playwright-user/repository");
  await right.fill("https://github.com/playwright-guest/");
  await form.getByRole("button", { name: "Fight" }).click();
  await expect(form.getByRole("alert")).toBeVisible();

  await left.fill("https://github.com/playwright-user?tab=repositories");
  await form.getByRole("button", { name: "Fight" }).click();
  await expect(page).toHaveURL(
    /\/compare\/playwright-user-vs-playwright-guest$/
  );

  await expect(left).toHaveValue("playwright-user");
  await left.fill("https://github.com/playwright-guest");
  await right.fill("https://github.com/playwright-user");
  await form.getByRole("button", { name: "New duel" }).click();
  await expect(page).toHaveURL(
    /\/compare\/playwright-guest-vs-playwright-user$/
  );
});

test("the hub rejects the same player twice", async ({ page }) => {
  await page.goto("/compare");
  const form = page.getByRole("form", { name: "Start a duel" });
  await form.getByLabel("Player 1").fill("https://github.com/octocat");
  await form.getByLabel("Player 2").fill("Octocat");
  await form.getByRole("button", { name: "Fight" }).click();
  await expect(form.getByRole("alert")).toHaveText(/two different developers/);
});

test("a pillar opens a player card and plays a duel", async ({ page }) => {
  await page.goto("/compare");
  const form = page.getByRole("form", { name: "Start a duel" });
  await form.getByLabel("Player 1").fill("octocat");
  await page
    .getByRole("button", { name: /playwright-user\s*1st/ })
    .press("Enter");
  const card = page.getByRole("dialog", { name: "playwright-user" });
  await expect(card).toContainText("Legend tier");
  await card.getByRole("button", { name: "Duel playwright-user" }).click();
  await expect(card.getByRole("status")).toHaveText(/playwright-user wins/);
  await expect(
    card.getByRole("link", { name: "See the full duel" })
  ).toHaveAttribute("href", "/compare/octocat-vs-playwright-user");
  // The page behind stays where it is while the card is open.
  await expect(page.locator("html")).toHaveCSS("overflow", "hidden");
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(page.locator("html")).not.toHaveCSS("overflow", "hidden");
});

test("the duel form works before the page's script has loaded", async ({
  browser,
  baseURL,
}) => {
  const context = await browser.newContext({
    baseURL,
    javaScriptEnabled: false,
  });
  const page = await context.newPage();
  await page.goto("/compare?vs=playwright-guest");
  const form = page.getByRole("form", { name: "Start a duel" });
  await expect(form.getByLabel("Player 2")).toHaveValue("playwright-guest");
  await form.getByLabel("Player 1").fill("@playwright-guest");
  await form.getByRole("button", { name: "Fight" }).click();
  await expect(form.getByRole("alert")).toHaveText(/two different developers/);
  await form.getByLabel("Player 1").fill("@playwright-user");
  await form.getByRole("button", { name: "Fight" }).click();
  await expect(page).toHaveURL(
    /\/compare\/playwright-user-vs-playwright-guest$/
  );
  await context.close();
});
