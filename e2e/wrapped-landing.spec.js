import { expect, test } from "@playwright/test";

test("Year in Code shows its own page to signed-out visitors", async ({
  page,
}) => {
  await page.goto("/wrapped?year=2025");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "GitHub Wrapped 2025"
  );
  await expect(
    page.getByRole("link", { name: "See your 2025 recap" })
  ).toHaveAttribute(
    "href",
    "/auth/signin?callbackUrl=%2Fwrapped%3Fyear%3D2025"
  );
  await expect(page).toHaveURL(/\/wrapped\?year=2025$/);
});
