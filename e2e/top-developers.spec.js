import { expect, test } from "@playwright/test";

test("the languages screen links every language", async ({ page }) => {
  await page.goto("/top/languages");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Pick a language"
  );
  await expect(page.getByRole("link", { name: /Rust/ })).toHaveAttribute(
    "href",
    "/top/rust"
  );
});

test("a language page ranks developers and links to their profiles", async ({
  page,
}) => {
  await page.goto("/top/rust");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Most followed Rust devs"
  );
  await expect(
    page.getByRole("link", { name: "@playwright-user", exact: true })
  ).toHaveAttribute("href", "/u/playwright-user");
  await expect(
    page.getByRole("link", { name: "Duel @playwright-user" })
  ).toHaveAttribute("href", "/compare?vs=playwright-user");
});

test("readers can look themselves up from the list", async ({ page }) => {
  await page.goto("/top/rust");
  await page.getByLabel("And you?").fill("octocat");
  await page.getByRole("button", { name: "See my tier" }).click();
  await expect(page).toHaveURL(/\/u\/octocat$/);
});

test("unknown languages are not found", async ({ page }) => {
  const res = await page.goto("/top/not-a-language");
  expect(res?.status()).toBe(404);
});

test("a country page ranks developers by location", async ({ page }) => {
  await page.goto("/top/country/india");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Most followed devs in India"
  );
  await expect(
    page.getByRole("link", { name: "@playwright-user", exact: true })
  ).toHaveAttribute("href", "/u/playwright-user");
  await expect(page.getByRole("link", { name: "Germany" })).toHaveAttribute(
    "href",
    "/top/country/germany"
  );
});

test("the countries screen links countries, and unknown ones are not found", async ({
  page,
}) => {
  await page.goto("/top/countries");
  await expect(page.getByRole("link", { name: "India" })).toHaveAttribute(
    "href",
    "/top/country/india"
  );
  const res = await page.goto("/top/country/atlantis");
  expect(res?.status()).toBe(404);
});

test("the hub is one screen with two ways on, also without the 3D scene", async ({
  page,
}) => {
  await page.goto("/top");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Most followed devs"
  );
  await expect(page.getByRole("main").getByRole("link")).toHaveText([
    "Leaderboard",
    "Pick a language",
    "Pick a country",
  ]);
  await page.getByRole("link", { name: "Pick a country" }).click();
  await expect(page).toHaveURL(/\/top\/countries$/);
  await page.getByRole("link", { name: "India" }).click();
  await expect(page).toHaveURL(/\/top\/country\/india$/);
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Pick a country"
  );
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Most followed devs"
  );
});

for (const [width, height] of [
  [1440, 900],
  [1366, 768],
  [390, 844],
])
  test(`nothing to scroll on the way to a list at ${width} by ${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    for (const path of ["/top", "/top/languages", "/top/countries"]) {
      await page.goto(path);
      const size = () =>
        page.evaluate(() => {
          const { scrollWidth, scrollHeight } = document.documentElement;
          return [scrollWidth - innerWidth, scrollHeight - innerHeight];
        });
      await expect.poll(size, { message: path }).toEqual([0, 0]);
    }
  });
