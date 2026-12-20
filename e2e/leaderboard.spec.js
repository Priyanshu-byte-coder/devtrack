import { expect, test } from "@playwright/test";

test("the podium shows the top three in rank order", async ({ page }) => {
  await page.goto("/leaderboard");
  const podium = page.getByRole("region", { name: "Top three" });
  const links = podium.getByRole("link");
  await expect(links.first()).toHaveAttribute("href", "/u/playwright-user");
  await expect(podium).toContainText("1st place");
});

test("filtered empty state does not send guests to protected settings", async ({
  page,
}) => {
  await page.goto("/leaderboard?tab=commits&period=week&lang=c%2B%2B");

  await expect(
    page.getByRole("heading", {
      name: "No leaderboard results for these filters",
    })
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Go to Settings" })).toHaveCount(
    0
  );
  await expect(page.getByRole("button", { name: "Clear" })).toBeVisible();
});

test("biggest climbers are listed from the daily snapshot", async ({
  page,
}) => {
  await page.goto("/leaderboard");
  const climbers = page.getByRole("region", { name: /Biggest climbers/ });
  await expect(climbers).toBeVisible();
  await expect(climbers.getByRole("listitem").first()).toContainText("Up");
});

// Picking "This week" is remembered for the next visit. Going back to "All
// time" (the default, no URL param) used to restore the saved "This week"
// straight away.
test("switching back to All time sticks", async ({ page }) => {
  await page.goto("/leaderboard");
  const range = page.getByRole("group", { name: "Time range" });

  await range.getByRole("button", { name: "This Week" }).click();
  await expect(page).toHaveURL(/period=week/);

  await range.getByRole("button", { name: "All Time" }).click();
  await expect(page).not.toHaveURL(/period=/);
  // Give the old restore a chance to kick in, then check nothing moved.
  await page.waitForTimeout(1500);
  await expect(page).not.toHaveURL(/period=/);
  await expect(range.getByRole("button", { name: "All Time" })).toHaveAttribute(
    "aria-pressed",
    "true"
  );

  // And it's remembered on the next visit.
  await page.reload();
  await page.waitForTimeout(1000);
  await expect(page).not.toHaveURL(/period=/);
});

// The Following view lists only you and the people you follow on GitHub
// (two fixture players in test mode), keeping their global ranks.
test("the Following view shows your circle with global ranks", async ({
  page,
  baseURL,
}) => {
  const { encode } = await import("next-auth/jwt");
  const token = await encode({
    secret:
      process.env.NEXTAUTH_SECRET ??
      "test-nextauth-secret-for-playwright-tests",
    token: {
      name: "dev-four",
      sub: "99004",
      githubLogin: "dev-four",
      githubId: "99004",
      accessToken: "mock-access-token",
    },
    maxAge: 3600,
  });
  const { hostname } = new URL(baseURL ?? "http://127.0.0.1:3000");
  await page.context().addCookies([
    {
      name: "next-auth.session-token",
      value: token,
      domain: hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: false,
    },
  ]);

  await page.goto("/leaderboard?view=following");
  await expect(page.getByText("Your circle")).toBeVisible();
  const list = page.getByRole("region", {
    name: "You and the players you follow",
  });
  await expect(list).toContainText("@octocat");
  await expect(list).toContainText("Following");
  await expect(list).toContainText("@dev-four");
  await expect(list).not.toContainText("@playwright-user");
  await expect(page.getByRole("region", { name: "Top three" })).toHaveCount(0);
});

// Place boards (fixture places live in lib/leaderboard-places).
async function signInAs(page, baseURL, login, id) {
  const { encode } = await import("next-auth/jwt");
  const token = await encode({
    secret:
      process.env.NEXTAUTH_SECRET ??
      "test-nextauth-secret-for-playwright-tests",
    token: {
      name: login,
      sub: id,
      githubLogin: login,
      githubId: id,
      accessToken: "mock-access-token",
    },
    maxAge: 3600,
  });
  const { hostname } = new URL(baseURL ?? "http://127.0.0.1:3000");
  await page.context().addCookies([
    {
      name: "next-auth.session-token",
      value: token,
      domain: hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
      secure: false,
    },
  ]);
}

test("a state board lists only that state's players, re-ranked", async ({
  page,
}) => {
  await page.goto("/leaderboard?country=IN&region=Gujarat");
  await expect(page.getByText("Hi-scores · Gujarat, India")).toBeVisible();
  const board = page.getByRole("navigation", { name: "Board" });
  await expect(board.getByRole("link", { name: "State" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  const podium = page.getByRole("region", { name: "Top three" });
  await expect(podium.getByRole("link").first()).toHaveAttribute(
    "href",
    "/u/playwright-user"
  );
  await expect(podium).toContainText("dev-three");
  await expect(podium).not.toContainText("octocat");
  await expect(
    page.getByRole("region", { name: "Your rank in Gujarat, India" })
  ).toContainText("Sign in to see where you'd rank in Gujarat, India.");
});

test("a city board lists only that city's players", async ({ page }) => {
  await page.goto("/leaderboard?country=IN&region=Gujarat&city=Ahmedabad");
  await expect(page.getByText("Hi-scores · Ahmedabad, Gujarat")).toBeVisible();
  const podium = page.getByRole("region", { name: "Top three" });
  await expect(podium).toContainText("dev-three");
  await expect(podium).not.toContainText("dev-four");
});

test("a guest picks a college from the College tab", async ({ page }) => {
  await page.goto("/leaderboard");
  await page
    .getByRole("navigation", { name: "Board" })
    .getByRole("link", { name: "College" })
    .click();
  await expect(page).toHaveURL(/scope=college/);
  const picker = page.getByRole("region", { name: "Pick a college" });
  await expect(picker).toContainText("IIT Bombay");
  await picker.getByRole("link", { name: /Nirma University/ }).click();
  await expect(page).toHaveURL(/college=Nirma\+University/);
  await expect(page).not.toHaveURL(/scope=/);
  await expect(page.getByText("Hi-scores · Nirma University")).toBeVisible();
  await expect(
    page.getByRole("region", { name: "Top three" })
  ).not.toContainText("dev-four");
});

test("the switcher moves to another board of the same kind", async ({
  page,
}) => {
  await page.goto("/leaderboard?country=IN&region=Gujarat");
  await page
    .getByLabel("Switch state")
    .selectOption({ label: "Karnataka (1)" });
  await expect(page).toHaveURL(/region=Karnataka/);
  await expect(page.getByText("Hi-scores · Karnataka, India")).toBeVisible();
});

test("a bad place link shows the worldwide board", async ({ page }) => {
  await page.goto("/leaderboard?country=XX");
  await expect(page.getByText("Hi-scores · worldwide")).toBeVisible();
});

test("a signed-in player sees all their ranks and their own boards", async ({
  page,
  baseURL,
}) => {
  // dev-four set India, Maharashtra and Pune, and no college.
  await signInAs(page, baseURL, "dev-four", "99004");
  await page.goto("/leaderboard");

  const ranks = page.getByRole("region", { name: "My ranks" });
  await expect(ranks.getByRole("link", { name: /World/ })).toBeVisible();
  await expect(ranks.getByRole("link", { name: /India/ })).toBeVisible();
  await expect(
    ranks.getByRole("link", { name: "#1 Maharashtra" })
  ).toBeVisible();
  await expect(ranks.getByRole("link", { name: "#1 Pune" })).toBeVisible();

  // Each scope tab opens the player's own board.
  const board = page.getByRole("navigation", { name: "Board" });
  await board.getByRole("link", { name: "City" }).click();
  await expect(page).toHaveURL(/city=Pune/);
  await expect(
    page.getByRole("region", { name: "Your rank in Pune, Maharashtra" })
  ).toContainText("You're #1 of 1 in Pune, Maharashtra.");

  // Gujarat's two players both score higher.
  await page.goto("/leaderboard?country=IN&region=Gujarat");
  await expect(
    page.getByRole("region", { name: "Your rank in Gujarat, India" })
  ).toContainText("If you were in Gujarat, India, you'd be #3 of 3.");

  // No college set: the tab opens the picker, with a way to add one.
  await board.getByRole("link", { name: "College" }).click();
  await expect(
    page.getByRole("region", { name: "Pick a college" })
  ).toContainText("Add your college in Settings");
});

test("places are ranked by their best players combined", async ({ page }) => {
  await page.goto("/leaderboard/places");
  const kinds = page.getByRole("navigation", { name: "Rank places by" });
  await expect(kinds.getByRole("link", { name: "Colleges" })).toHaveAttribute(
    "aria-current",
    "page"
  );
  // Nirma has two players on the board; every other college has one.
  const colleges = page.getByRole("region", { name: "Colleges ranked" });
  await expect(colleges.getByRole("listitem").first()).toContainText(
    "Nirma University"
  );

  await kinds.getByRole("link", { name: "States" }).click();
  // Four states: the top three stand on the podium, Gujarat first.
  const podium = page.getByRole("region", { name: "Top three places" });
  await expect(podium.getByRole("listitem").first()).toContainText("Gujarat");
  await expect(
    page.getByRole("region", { name: "States ranked" }).getByRole("listitem")
  ).toHaveCount(1);

  // A place opens its own player board.
  await podium.getByRole("link", { name: "Gujarat", exact: true }).click();
  await expect(page).toHaveURL(/country=IN&region=Gujarat/);
  await expect(page.getByText("Hi-scores · Gujarat, India")).toBeVisible();
});

test("a signed-in player sees where their places rank", async ({
  page,
  baseURL,
}) => {
  // dev-four set India, Maharashtra and Pune, and no college.
  await signInAs(page, baseURL, "dev-four", "99004");
  await page.goto("/leaderboard/places?by=state");

  const yours = page.getByRole("region", { name: "Your places" });
  await expect(
    yours.getByRole("link", { name: /^#\d+ Maharashtra$/ })
  ).toHaveAttribute("aria-current", "page");
  const card = page.getByRole("region", { name: "Your state" });
  await expect(card).toContainText("Maharashtra");
  await expect(card).toContainText(/#\d+\s*of \d+/);

  await page
    .getByRole("navigation", { name: "Rank places by" })
    .getByRole("link", { name: "Colleges" })
    .click();
  await expect(
    page.getByRole("region", { name: "Your college" })
  ).toContainText("Add your college in Settings");
});
