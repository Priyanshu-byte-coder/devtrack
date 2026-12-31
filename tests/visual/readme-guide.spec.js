import { expect, test } from "@playwright/test";
import { encode } from "next-auth/jwt";

const authSecret =
  process.env.NEXTAUTH_SECRET || "test-nextauth-secret-for-playwright-tests";

async function setTheme(page, theme) {
  await page.addInitScript((themeName) => {
    window.localStorage.setItem("theme", themeName);
    document.documentElement.dataset.theme = themeName;

    if (themeName === "dark") {
      document.documentElement.classList.add("dark");
    } else {
      document.documentElement.classList.remove("dark");
    }
  }, theme);

  await page.emulateMedia({
    colorScheme: theme === "dark" ? "dark" : "light",
  });
}

async function mockAuthenticatedSession(page) {
  const sessionToken = await encode({
    secret: authSecret,
    token: {
      name: "Playwright User",
      email: "playwright@example.com",
      sub: "12345",
      githubLogin: "playwright-user",
      githubId: "12345",
      accessToken: "test-token",
    },
    maxAge: 60 * 60,
  });

  await page.context().addCookies([
    {
      name: "next-auth.session-token",
      value: sessionToken,
      domain: "127.0.0.1",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: false,
      expires: Math.floor(Date.now() / 1000) + 60 * 60,
    },
  ]);
}

const viewports = [
  { name: "desktop", width: 1280, height: 900 },
  { name: "mobile", width: 390, height: 844 },
];

const themes = [
  { name: "dark", value: "dark" },
  { name: "light", value: "light" },
];

for (const viewport of viewports) {
  for (const theme of themes) {
    for (const signedIn of [true, false]) {
      test(`README guide ${signedIn ? "signed-in" : "signed-out"} ${viewport.name} ${theme.name}`, async ({
        page,
      }, testInfo) => {
        await page.setViewportSize({
          width: viewport.width,
          height: viewport.height,
        });

        if (signedIn) {
          await mockAuthenticatedSession(page);
        }

        await setTheme(page, theme.value);
        await page.goto("/guides/github-stats-readme", {
          waitUntil: "load",
        });

        await expect(
          page.getByRole("heading", {
            name: "How to add GitHub stats to your profile README",
            exact: true,
          })
        ).toBeVisible({ timeout: 30_000 });

        if (signedIn) {
          await expect(
            page.getByRole("button", { name: "Copy README snippet" })
          ).toBeVisible();

          await expect(page.locator("article")).toContainText(
            "user=playwright-user"
          );
          await expect(page.locator("article")).not.toContainText("YOUR_LOGIN");
        } else {
          await expect(page.locator("article")).toContainText("YOUR_LOGIN");
          await expect(
            page
              .locator("article")
              .getByRole("link", { name: "Sign in with GitHub", exact: true })
              .last()
          ).toBeVisible();
          await expect(
            page.getByRole("button", { name: "Copy README snippet" })
          ).toHaveCount(0);
        }

        await page.evaluate(() => document.fonts.ready);
        await page
          .waitForLoadState("networkidle", { timeout: 5_000 })
          .catch(() => {});

        const filename =
          `readme-guide-${signedIn ? "signed-in" : "signed-out"}-` +
          `${viewport.name}-${theme.name}.png`;

        await page.screenshot({
          path: testInfo.outputPath(filename),
          fullPage: true,
          animations: "disabled",
        });

        await testInfo.attach(filename, {
          path: testInfo.outputPath(filename),
          contentType: "image/png",
        });
      });
    }
  }
}
