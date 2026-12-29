import { expect, test } from "@playwright/test";

test("public profile route renders without requiring authentication", async ({
  page,
}) => {
  await page.goto("/u/playwright-user");

  await expect(page).toHaveURL(/\/u\/playwright-user$/);
  await expect(
    page.getByRole("link", { name: "Sign in with GitHub" })
  ).toHaveCount(0);
});

test("invalid public profile username shows 404 page", async ({ page }) => {
  const response = await page.goto("/u/non-existent-user-12345");

  expect(response?.status()).toBe(404);

  await expect(
    page.getByRole("heading", { name: "Profile Not Found" })
  ).toBeVisible();
  await expect(
    page.getByText("This profile is not available or has not been made public.")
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
    page.getByRole("link", { name: "Is this you? Sign in to claim" })
  ).toHaveAttribute("href", "/claim?login=playwright-guest");
  await expect(
    page.getByRole("heading", { name: /would rank #\d+/i })
  ).toBeVisible();
});

test("a ranked player's profile shows the ranks around them", async ({
  page,
}) => {
  await page.goto("/u/playwright-user");
  const street = page.getByRole("region", { name: "Neighbours by rank" });
  await expect(street.getByRole("listitem")).toHaveCount(5);
  await expect(street.locator("[aria-current]")).toContainText(
    "@playwright-user"
  );
  await expect(street.getByRole("link", { name: "@octocat" })).toHaveAttribute(
    "href",
    "/u/octocat"
  );
});

test.describe("public profile on a phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  for (const theme of ["arcade", "daylight", "terminal", "synthwave"]) {
    test(`page is no wider than the viewport (${theme})`, async ({ page }) => {
      await page.addInitScript((t) => {
        localStorage.setItem("theme", t);
      }, theme);
      await page.goto("/u/playwright-user");

      // The score history data table is visually hidden but must stay
      // reachable by screen readers.
      await expect(
        page.getByRole("table", { name: /score and rank history/i })
      ).toHaveCount(1);
      await expect(page.locator("html")).toHaveAttribute("data-theme", theme);

      // Invisible content still widens the layout viewport, which lets the
      // whole page pan sideways on mobile.
      await expect
        .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
        .toBe(390);
    });
  }
});

test("public profile shows the Hall of Fame trophy shelf", async ({ page }) => {
  await page.goto("/u/playwright-user");

  const hall = page.getByRole("region", { name: "Hall of Fame" });
  await expect(hall).toBeVisible();
  await expect(hall.getByRole("listitem")).toHaveCount(6 + 3);
  await expect(hall.getByText("1,284")).toBeVisible();
  await expect(hall.getByRole("link", { name: "vercel" })).toHaveAttribute(
    "href",
    "https://github.com/vercel"
  );

  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await hall.scrollIntoViewIfNeeded();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth
    );
    expect(overflow).toBeLessThanOrEqual(0);
  }
});
