import { expect, test } from "@playwright/test";

async function signIn(page, baseURL) {
  const { encode } = await import("next-auth/jwt");
  const value = await encode({
    secret:
      process.env.NEXTAUTH_SECRET ??
      "test-nextauth-secret-for-playwright-tests",
    token: {
      name: "playwright-user",
      sub: "12345",
      githubLogin: "playwright-user",
      githubId: "12345",
      accessToken: "mock-access-token",
    },
    maxAge: 3600,
  });
  await page.context().addCookies([
    {
      name: "next-auth.session-token",
      value,
      domain: new URL(baseURL ?? "http://127.0.0.1:3000").hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: false,
    },
  ]);
}

test("guests see who won and sign in for the other rounds", async ({
  page,
}) => {
  const response = await page.goto(
    "/compare/playwright-user-vs-playwright-guest"
  );
  await expect(page.getByRole("region", { name: "Result" })).toContainText(
    "@playwright-user wins"
  );
  await expect(
    page.getByRole("link", { name: "Sign in to see all 8 rounds" })
  ).toHaveAttribute(
    "href",
    "/auth/signin?callbackUrl=%2Fcompare%2Fplaywright-user-vs-playwright-guest%23rounds-heading"
  );
  // They're dared to take on the winner, with only their own name to add.
  await expect(
    page.getByRole("heading", { name: "Think you can beat @playwright-user?" })
  ).toBeVisible();
  const form = page.getByRole("form", { name: "Start a duel" });
  await expect(form.getByLabel("Player 1")).toHaveValue("");
  await expect(form.getByLabel("Player 2")).toHaveValue("playwright-user");
  // The locked numbers aren't on the page at all, not just covered up.
  expect(await response.text()).not.toContain("Pull requests: @");
});

test("a duel scores two developers round by round", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL);
  await page.goto("/compare/Playwright-User-vs-playwright-guest");

  await expect(page).toHaveURL(
    /\/compare\/playwright-user-vs-playwright-guest$/
  );
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "@playwright-user vs @playwright-guest"
  );
  const result = page.getByRole("region", { name: "Result" });
  await expect(result).toContainText("@playwright-user wins");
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

test("a duel's own player gets a rematch, and /compare knows who they are", async ({
  page,
  baseURL,
}) => {
  await signIn(page, baseURL);
  await page.goto("/compare/playwright-user-vs-playwright-guest");
  await expect(page.getByRole("heading", { name: "Rematch" })).toBeVisible();

  await page.goto("/compare?vs=octocat");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Challenge @octocat"
  );
  const form = page.getByRole("form", { name: "Start a duel" });
  await expect(form.getByLabel("Player 1")).toHaveValue("playwright-user");
  await expect(form.getByLabel("Player 2")).toHaveValue("octocat");
});

test("a duel with an unknown player is a no contest", async ({ page }) => {
  await page.goto("/compare/playwright-user-vs-nobody-here-123");
  await expect(page.getByRole("heading", { name: "No contest" })).toBeVisible();
});

test("the compare hub starts a duel", async ({ page }) => {
  await page.goto("/compare");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(
    "Compare developers"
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

  await expect(left).toHaveValue("");
  await expect(right).toHaveValue("playwright-user");
  await left.fill("https://github.com/playwright-guest");
  await right.fill("https://github.com/playwright-user");
  await form.getByRole("button", { name: "Fight" }).click();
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
