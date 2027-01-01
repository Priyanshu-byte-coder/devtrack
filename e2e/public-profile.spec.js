import { expect, test } from "@playwright/test";

test("public profile route renders without requiring authentication", async ({
  page,
}) => {
  await page.goto("/u/playwright-user");

  await expect(page).toHaveURL(/\/u\/playwright-user$/);
  await expect(
    page
      .getByRole("region", { name: "What's your rank?" })
      .getByRole("link", { name: "Sign in with GitHub" })
  ).toHaveAttribute("href", "/api/auth/signin/github?callbackUrl=/claim");
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    /\/u\/playwright-user\/opengraph-image$/
  );
});

test("a link to a card somebody made previews that card", async ({ page }) => {
  const spec = "wide-rocket-pink-score.prs";
  await page.goto(`/u/playwright-user?card=${spec}`);

  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    "content",
    new RegExp(`/api/badge/card/playwright-user/${spec}$`)
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    "href",
    /\/u\/playwright-user$/
  );
  await expect(
    page.getByRole("link", { name: "Make your own card" })
  ).toHaveAttribute("href", "/claim");
});

test("invalid public profile username shows 404 page", async ({ page }) => {
  const response = await page.goto("/u/non-existent-user-12345");

  expect(response?.status()).toBe(404);

  await expect(
    page.getByRole("heading", { name: "Profile Not Found" })
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Make it public" })
  ).toHaveAttribute("href", "/claim");
  await expect(
    page.getByRole("textbox", { name: "Look up any developer" })
  ).toBeVisible();
});

test("GitHub users who haven't joined get a guest profile with a claim link", async ({
  page,
}) => {
  await page.goto("/u/Playwright-Guest");

  await expect(page).toHaveURL(/\/u\/playwright-guest$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "@playwright-guest"
  );
  await expect(page.getByText("Not on DevTrack yet")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Is this you? Sign in to see your rank" })
  ).toHaveAttribute("href", "/claim?login=playwright-guest");
  await expect(
    page.getByRole("heading", { name: /rank locked/i })
  ).toBeVisible();
  await expect(
    page.getByRole("img", { name: "@playwright-guest's card: rank locked" })
  ).toBeVisible();
});

test.describe("public profile on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("page is no wider than the viewport", async ({ page }) => {
    await page.goto("/u/playwright-user");

    // The score history data table is visually hidden but must stay
    // reachable by screen readers.
    await expect(
      page.getByRole("table", { name: /score and rank history/i })
    ).toHaveCount(1);

    // Invisible content still widens the layout viewport, which lets the
    // whole page pan sideways on mobile.
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBe(390);
  });

  test("the rank band stacks with a full-width button", async ({ page }) => {
    await page.goto("/u/playwright-user");

    const band = page.getByRole("region", { name: "What's your rank?" });
    const button = band.getByRole("link", { name: "Sign in with GitHub" });
    const field = band.getByRole("textbox");
    const [buttonBox, fieldBox] = [
      await button.boundingBox(),
      await field.boundingBox(),
    ];
    expect(buttonBox.width).toBeGreaterThan(300);
    expect(fieldBox.y).toBeGreaterThan(buttonBox.y + buttonBox.height);
  });
});

test("public profile shows the Hall of Fame trophy shelf", async ({ page }) => {
  await page.goto("/u/playwright-user");

  const hall = page.getByRole("region", { name: "Hall of Fame" });
  await expect(hall).toBeVisible();
  await expect(hall.getByRole("listitem")).toHaveCount(11 + 3);
  await expect(hall.getByText("1,284")).toBeVisible();
  await expect(hall.getByRole("progressbar")).toHaveCount(11);
  await expect(hall.getByText("1,216 more commits for Platinum")).toBeVisible();
  // The closest badge comes first.
  await expect(hall.getByRole("listitem").first()).toContainText("Closest");
  await expect(hall.getByRole("link", { name: "vercel" })).toHaveAttribute(
    "href",
    "https://github.com/vercel"
  );

  for (const width of [360, 390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await hall.scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
