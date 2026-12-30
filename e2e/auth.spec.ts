import { expect, test } from "@playwright/test";

/**
 * auth.spec.ts
 * Covers: landing page loads, "Sign up with GitHub" button present,
 * GitHub sign-in starts, and unauthenticated dashboard protection.
 */

test("[Auth E2E] landing page loads with H1 heading", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page).toHaveTitle(/DevTrack/i);
});

test("[Auth E2E] Sign up with GitHub button is visible on landing", async ({
  page,
}) => {
  await page.goto("/");
  const signInBtn = page
    .getByRole("link", { name: /sign up with github/i })
    .first();
  await expect(signInBtn).toBeVisible();
});

test("[Auth E2E] Sign up with GitHub button points to the sign-in page", async ({
  page,
}) => {
  await page.goto("/");
  const signInBtn = page
    .getByRole("link", { name: /sign up with github/i })
    .first();
  await expect(signInBtn).toHaveAttribute(
    "href",
    "/auth/signin?callbackUrl=%2Fdashboard"
  );
});

test("[Auth E2E] GitHub sign-in starts from the landing page", async ({
  page,
}) => {
  // Stand in for NextAuth's answer, which would send the browser to GitHub.
  await page.route("**/api/auth/signin/github**", async (route) => {
    await route.fulfill({ json: { url: "/terms?mock-github=1" } });
  });

  await page.goto("/");
  const signInBtn = page
    .getByRole("link", { name: /sign up with github/i })
    .first();

  await signInBtn.click();
  await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=%2Fdashboard$/);

  const [request] = await Promise.all([
    page.waitForRequest("**/api/auth/signin/github**"),
    page.getByRole("button", { name: "Sign in with GitHub" }).click(),
  ]);

  expect(request.method()).toBe("POST");
  expect(new URLSearchParams(request.postData() ?? "").get("callbackUrl")).toBe(
    "/dashboard"
  );
  await expect(page).toHaveURL(/mock-github=1/);
});

test("[Auth E2E] /dashboard sends unauthenticated users to sign in and back", async ({
  page,
}) => {
  await page.goto("/dashboard", { waitUntil: "load" });
  await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=%2Fdashboard$/, {
    timeout: 10_000,
  });
});

test("[Auth E2E] the cancelled sign-in message stays once the URL is clean", async ({
  page,
}) => {
  await page.goto("/auth/signin?callbackUrl=%2Fclaim&error=Callback");
  await expect(page).toHaveURL(/\/auth\/signin\?callbackUrl=%2Fclaim$/);
  // Give the router time to follow the cleaned URL.
  await page.waitForTimeout(500);
  await expect(page.getByText("Sign-in didn't finish")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Look around without signing in" })
  ).toBeVisible();
});

test("[Auth E2E] landing page shows DevTrack feature section", async ({
  page,
}) => {
  await page.goto("/");
  // Features section or a recognised feature keyword must be present.
  const features = page.locator("#features");
  await expect(features).toBeVisible();
});
