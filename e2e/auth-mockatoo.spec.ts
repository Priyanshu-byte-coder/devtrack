import { expect, test } from "@playwright/test";

const mockatooEmail = process.env.MOCKATOO_TEST_EMAIL;
const mockatooPassword = process.env.MOCKATOO_TEST_PASSWORD;

test("[Auth E2E] reaches Mockatoo for GitHub sign-in", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("link", { name: /sign in with github/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/auth\/signin/);
  await page.getByRole("button", { name: /sign in with github/i }).click();
  await expect(page).toHaveURL(
    /app\.mockatoo\.globalunderdog\.com\/(?:login|github\/login\/oauth\/authorize)/
  );
});

test("[Auth E2E] completes GitHub sign-in with Mockatoo", async ({
  page,
}, testInfo) => {
  test.skip(
    !mockatooEmail || !mockatooPassword,
    "MOCKATOO_TEST_EMAIL and MOCKATOO_TEST_PASSWORD are not set"
  );

  await page.goto("/");
  await page
    .getByRole("link", { name: /sign in with github/i })
    .first()
    .click();
  await expect(page).toHaveURL(/\/auth\/signin/);
  await page.getByRole("button", { name: /sign in with github/i }).click();
  await expect(page).toHaveURL(
    /app\.mockatoo\.globalunderdog\.com\/(?:login|github\/login\/oauth\/authorize)/
  );
  const emailInput = page.locator("#email");
  const authorizeButton = page.getByRole("button", { name: "Authorize" });
  const dumpConsentFailure = async () => {
    const screenshotPath = testInfo.outputPath("mockatoo-consent-failure.png");
    await page.screenshot({ path: screenshotPath, fullPage: true });
    await testInfo.attach("mockatoo-consent-failure", {
      path: screenshotPath,
      contentType: "image/png",
    });
    console.log("Mockatoo consent diagnostic URL:", page.url());
    console.log(
      "Mockatoo consent diagnostic body:",
      (await page.locator("body").innerText()).slice(0, 400)
    );
  };
  try {
    await Promise.race([
      emailInput.waitFor({ state: "visible", timeout: 10_000 }),
      authorizeButton.waitFor({ state: "visible", timeout: 10_000 }),
    ]);
  } catch (error) {
    await dumpConsentFailure();
    throw error;
  }
  if (await emailInput.isVisible()) {
    await emailInput.fill(mockatooEmail as string);
    await page.locator("#password").fill(mockatooPassword as string);
    await page.getByRole("button", { name: "Log in with password" }).click();
    try {
      await authorizeButton.waitFor({ state: "visible", timeout: 10_000 });
    } catch (error) {
      await dumpConsentFailure();
      throw error;
    }
  }
  await authorizeButton.click();
  await expect(page).toHaveURL(/\/dashboard(?:$|\?)/);
});
