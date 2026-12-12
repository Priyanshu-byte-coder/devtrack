import { expect, test } from "@playwright/test";

test("the rank checker opens the profile for a username", async ({ page }) => {
  await page.goto("/github-rank");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "What's my GitHub rank?"
  );
  await page.getByLabel("Look up any developer").fill("@playwright-user");
  await page.getByRole("button", { name: "Go" }).click();
  // The profile route may compile on first visit in dev.
  await expect(page).toHaveURL(/\/u\/playwright-user$/, { timeout: 15_000 });
});
