import { expect, test } from "@playwright/test";

test("the guides index links every guide", async ({ page }) => {
  await page.goto("/guides");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Guides");
  await page
    .getByRole("link", {
      name: /How to add GitHub stats to your profile README/,
    })
    .click();
  await expect(page).toHaveURL(/\/guides\/github-stats-readme$/);
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "GitHub stats"
  );
  await expect(
    page.getByRole("heading", { name: "Quick answers" })
  ).toBeVisible();
});

test("guides carry article and FAQ structured data", async ({ page }) => {
  await page.goto("/guides/github-streak");
  const blocks = await page
    .locator('script[type="application/ld+json"]')
    .allTextContents();
  const types = blocks.flatMap((b) => {
    const data = JSON.parse(b);
    return (Array.isArray(data) ? data : [data]).map((d) => d["@type"]);
  });
  expect(types).toEqual(
    expect.arrayContaining(["TechArticle", "FAQPage", "BreadcrumbList"])
  );
});

test("the README guide fills the badges in with the name you type", async ({
  page,
}) => {
  await page.goto("/guides/github-stats-readme");
  const article = page.locator("article");
  const copy = page.getByRole("button", { name: "Copy README snippet" });
  await expect(article).toContainText("YOUR_LOGIN");
  await expect(copy).toHaveCount(0);
  await page.getByLabel("Your GitHub username").fill("@octocat");
  await expect(article).toContainText("rank?user=octocat");
  await expect(article).not.toContainText("YOUR_LOGIN");
  await expect(copy).toBeVisible();
});

test("unknown guides are not found", async ({ page }) => {
  const res = await page.goto("/guides/not-a-guide");
  expect(res?.status()).toBe(404);
});

test("the code review guide is reachable from the guides index", async ({
  page,
}) => {
  await page.goto("/guides");
  await page
    .getByRole("link", {
      name: /Reviewing other people's pull requests/,
    })
    .click();
  await expect(page).toHaveURL("/guides/code-review-for-beginners");
  await expect(page.getByRole("heading", { level: 1 })).toContainText(
    "Reviewing other people's pull requests"
  );
  await expect(
    page.getByRole("heading", { name: "Quick answers" })
  ).toBeVisible();
});
test("the portfolio GitHub badges guide is discoverable and renders", async ({
  page,
}) => {
  await page.goto("/guides");
  await page
    .getByRole("link", {
      name: /Show your GitHub stats on your portfolio site/,
    })
    .click();
  await expect(page).toHaveURL(/\/guides\/github-badges-on-your-website$/);
  await expect(
    page.getByRole("heading", {
      level: 1,
      name: "Show your GitHub stats on your portfolio site",
    })
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Quick answers" })
  ).toBeVisible();
  await expect(page.getByText(/s-maxage=3600/)).toBeVisible();
});
