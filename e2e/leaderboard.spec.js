import { expect, test } from "@playwright/test";

test("the podium shows the top three in rank order", async ({ page }) => {
  await page.goto("/leaderboard");
  const podium = page.getByRole("region", { name: "Top three" });
  const links = podium.getByRole("link");
  await expect(links.first()).toHaveAttribute("href", "/u/playwright-user");
  await expect(podium).toContainText("1st place");
  // Automated browsers get the flat podium, not the 3D one: never neither.
  await expect(podium).toHaveAttribute("data-state", /^(live|flat)$/);
  await expect(links.first()).toBeVisible();
});

test("anybody on the board is found by name, with who they pass next", async ({
  page,
}) => {
  await page.goto("/leaderboard");
  const finder = page.getByRole("search", { name: "Where do you stand?" });
  const field = finder.getByLabel("GitHub username");
  await expect(page.getByRole("region", { name: "Top three" })).toHaveAttribute(
    "data-gold",
    ""
  );

  await field.fill("@Dev-Four");
  await field.press("Enter");
  await expect(finder.getByRole("status")).toContainText(
    /dev-four is 5th of 5\. \d+ more points to pass dev-three/
  );
  await expect(
    finder.getByRole("link", { name: "Duel", exact: true })
  ).toHaveAttribute("href", "/compare?vs=dev-four");
  await field.press("Escape");
  await expect(
    finder.getByRole("link", { name: "Duel", exact: true })
  ).toHaveCount(0);

  await field.fill("nobody-here-123");
  await field.press("Enter");
  await expect(finder.getByRole("status")).toContainText("isn't on this board");
  await expect(
    finder.getByRole("link", { name: "See their stats" })
  ).toHaveAttribute("href", "/u/nobody-here-123");
});

test("another board turns the cards over and is not left busy", async ({
  page,
}) => {
  await page.goto("/leaderboard");
  const podium = page.getByRole("region", { name: "Top three" });
  await expect(podium).toHaveAttribute("data-gold", "");
  await expect(podium).toContainText("points");

  await page.getByRole("button", { name: /^Rank by/ }).click();
  await page.getByRole("link", { name: "Commits", exact: true }).click();
  await expect(page).toHaveURL(/tab=commits/);
  await expect(podium.getByRole("listitem").first()).toContainText("commits");
  // The open board again: nothing to wait for.
  await page.getByRole("button", { name: /^Period/ }).click();
  await page
    .getByRole("group", { name: "Time range" })
    .getByRole("button", { name: "All time" })
    .click();
  // The three are open again, whoever they are.
  await expect(podium.getByRole("link").nth(2)).toBeVisible();
  await expect(page.locator("[data-busy]")).toHaveCount(0);
});

test("a tap on a row offers the profile and a duel", async ({ browser }) => {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const page = await context.newPage();
  await page.goto("/leaderboard");
  const row = page.getByRole("listitem").filter({ hasText: "dev-four" });
  await row.getByRole("link", { name: "dev-four", exact: true }).tap();
  await expect(row).toContainText("to pass dev-three");
  await expect(row.getByRole("link", { name: "Profile" })).toHaveAttribute(
    "href",
    "/u/dev-four"
  );
  await expect(page).toHaveURL(/\/leaderboard$/);
  await context.close();
});

test("a row leads to a duel with its player", async ({ page }) => {
  await page.goto("/leaderboard");
  await expect(
    page.getByRole("link", { name: "Duel dev-four" })
  ).toHaveAttribute("href", "/compare?vs=dev-four");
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
  const openRange = () => page.getByRole("button", { name: /^Period/ }).click();

  await openRange();
  await range.getByRole("button", { name: "This week" }).click();
  await expect(page).toHaveURL(/period=week/);
  await expect(range).toBeHidden();

  await openRange();
  await range.getByRole("button", { name: "All time" }).click();
  await expect(page).not.toHaveURL(/period=/);
  // Give the old restore a chance to kick in, then check nothing moved.
  await page.waitForTimeout(1500);
  await expect(page).not.toHaveURL(/period=/);
  await openRange();
  await expect(range.getByRole("button", { name: "All time" })).toHaveAttribute(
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
  await expect(list).toContainText("octocat");
  await expect(list).toContainText("Following");
  await expect(list).toContainText("dev-four");
  await expect(list).not.toContainText("playwright-user");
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

// The open board's name is the page heading, and the trail above it leads
// back up: World › India › Gujarat above "Ahmedabad".
const heading = (page) => page.getByRole("heading", { level: 1 });
const trail = (page) => page.getByRole("navigation", { name: "Breadcrumb" });
const boardTab = (page, name) =>
  page
    .getByRole("navigation", { name: "Board" })
    .getByRole("link", { name, exact: true });

test("a state board lists only that state's players, re-ranked", async ({
  page,
}) => {
  await page.goto("/leaderboard?country=IN&region=Gujarat");
  await expect(heading(page)).toHaveText("Gujarat");
  await expect(
    page.getByText("Players in Gujarat, India, ranked by")
  ).toBeVisible();
  await expect(boardTab(page, "State")).toHaveAttribute("aria-current", "page");
  await expect(
    trail(page).getByRole("link", { name: "India" })
  ).toHaveAttribute("href", /country=IN$/);
  const podium = page.getByRole("region", { name: "Top three" });
  await expect(podium.getByRole("link").first()).toHaveAttribute(
    "href",
    "/u/playwright-user"
  );
  await expect(podium).toContainText("dev-three");
  await expect(podium).not.toContainText("octocat");
  // Signed out, the podium itself asks where they'd land.
  await expect(podium).toContainText(
    "Sign in with GitHub to see where you'd land in Gujarat, India."
  );
});

test("a city board leads back up to its state and country", async ({
  page,
}) => {
  await page.goto("/leaderboard?country=IN&region=Gujarat&city=Ahmedabad");
  await expect(heading(page)).toHaveText("Ahmedabad");
  await expect(trail(page)).toHaveText(/^World.*India.*Gujarat$/);
  await expect(boardTab(page, "City")).toHaveAttribute("aria-current", "page");
  const podium = page.getByRole("region", { name: "Top three" });
  await expect(podium).toContainText("dev-three");
  await expect(podium).not.toContainText("dev-four");

  // The State tab goes up to this city's state, not a picker.
  await boardTab(page, "State").click();
  await expect(page).toHaveURL(/country=IN&region=Gujarat$/);
  await expect(heading(page)).toHaveText("Gujarat");

  // The trail goes back to World.
  await trail(page).getByRole("link", { name: "World" }).click();
  await expect(page).not.toHaveURL(/country=/);
  await expect(heading(page)).toHaveText("Leaderboard");
  await expect(boardTab(page, "World")).toHaveAttribute("aria-current", "page");
});

test("a guest picks a college from the College tab", async ({ page }) => {
  await page.goto("/leaderboard");
  await boardTab(page, "College").click();
  await expect(page).toHaveURL(/scope=college/);
  await expect(heading(page)).toHaveText("Pick a college");
  const picker = page.getByRole("region", { name: "Pick a college" });
  await expect(picker).toContainText("IIT Bombay");
  await picker.getByRole("link", { name: /Nirma University/ }).click();
  await expect(page).toHaveURL(/college=Nirma\+University/);
  await expect(page).not.toHaveURL(/scope=/);
  await expect(heading(page)).toHaveText("Nirma University");
  await expect(trail(page)).toHaveText("World");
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
  await expect(heading(page)).toHaveText("Karnataka");
});

test("a bad place link shows the worldwide board", async ({ page }) => {
  await page.goto("/leaderboard?country=XX");
  await expect(heading(page)).toHaveText("Leaderboard");
  await expect(boardTab(page, "World")).toHaveAttribute("aria-current", "page");
});

test("a signed-in player sees all their ranks and their own boards", async ({
  page,
  baseURL,
}) => {
  // dev-four set India, Maharashtra and Pune, and no college.
  await signInAs(page, baseURL, "dev-four", "99004");
  await page.goto("/leaderboard");

  // One card holds the rank: the open board's in big, the others as links.
  const you = page.getByRole("region", { name: "Your rank" });
  await expect(you).toContainText("You in the world");
  const ranks = you.getByRole("navigation", { name: "My ranks" });
  await expect(ranks.getByRole("link", { name: /World/ })).toHaveCount(0);
  await expect(ranks.getByRole("link", { name: /India/ })).toBeVisible();
  await expect(
    ranks.getByRole("link", { name: "#1 Maharashtra" })
  ).toBeVisible();
  await expect(ranks.getByRole("link", { name: "#1 Pune" })).toBeVisible();
  // The podium has no second copy of the rank.
  await expect(
    page.getByRole("region", { name: "Top three" }).getByText(/^You in/)
  ).toHaveCount(0);

  // From World, each kind of board opens the player's own one.
  await boardTab(page, "City").click();
  await expect(page).toHaveURL(/city=Pune/);
  await expect(you).toContainText("You in Pune, Maharashtra");
  await expect(you).toContainText(/#1\s*of \d+/);
  await expect(ranks.getByRole("link", { name: /Pune/ })).toHaveCount(0);
  await expect(ranks.getByRole("link", { name: /World/ })).toBeVisible();

  await boardTab(page, "State").click();
  await expect(page).toHaveURL(/region=Maharashtra$/);
  await expect(you).toContainText("You in Maharashtra, India");

  // Gujarat's two players both score higher.
  await page.goto("/leaderboard?country=IN&region=Gujarat");
  await expect(you).toContainText(
    "If you were in Gujarat, India, you'd be #3 of 3."
  );

  // No college set: College opens the picker, with a way to add one.
  await boardTab(page, "College").click();
  await expect(
    page.getByRole("region", { name: "Pick a college" })
  ).toContainText("Add your college in Settings");
});

test("places are ranked by their best players combined", async ({ page }) => {
  await page.goto("/leaderboard/places");
  await expect(boardTab(page, "Top places")).toHaveAttribute(
    "aria-current",
    "page"
  );
  await expect(heading(page)).toHaveText("Top colleges");
  const kinds = page.getByRole("navigation", { name: "Rank places by" });
  await expect(kinds.getByRole("link", { name: /Colleges/ })).toHaveAttribute(
    "aria-current",
    "page"
  );
  // Nirma has two players on the board; every other college has one.
  const colleges = page.getByRole("region", { name: "Colleges ranked" });
  await expect(colleges.getByRole("listitem").first()).toContainText(
    "Nirma University"
  );

  await kinds.getByRole("link", { name: /States/ }).click();
  await expect(heading(page)).toHaveText("Top states");
  // Four states, but only Gujarat has two players: the one-player states
  // wait, and with fewer than three ranked there's no podium.
  const states = page.getByRole("region", { name: "States ranked" });
  await expect(states.getByRole("listitem")).toHaveCount(1);
  await expect(states.getByRole("listitem").first()).toContainText("Gujarat");
  await expect(
    page.getByRole("region", { name: "Top three places" })
  ).toHaveCount(0);
  await expect(
    page.getByText("3 more with under 2 players, not ranked yet")
  ).toBeVisible();

  // A place opens its own player board, and Top places goes back to states.
  await states.getByRole("link", { name: "Gujarat", exact: true }).click();
  await expect(page).toHaveURL(/country=IN&region=Gujarat/);
  await expect(heading(page)).toHaveText("Gujarat");
  await expect(boardTab(page, "Top places")).toHaveAttribute(
    "href",
    /by=state/
  );
});

test("a places link may name the kind in the plural", async ({ page }) => {
  await page.goto("/leaderboard/places?by=cities");
  await expect(heading(page)).toHaveText("Top cities");
  await expect(
    page
      .getByRole("navigation", { name: "Rank places by" })
      .getByRole("link", { name: /Cities/ })
  ).toHaveAttribute("aria-current", "page");
});

test("a signed-in player sees where their places rank", async ({
  page,
  baseURL,
}) => {
  // dev-four set India, Maharashtra and Pune, and no college.
  await signInAs(page, baseURL, "dev-four", "99004");
  await page.goto("/leaderboard/places?by=country");

  const country = page.getByRole("region", { name: "Your country" });
  await expect(country).toContainText("India");
  await expect(country).toContainText(/#\d+\s*of \d+/);

  // Maharashtra has only dev-four: not ranked yet, and the card says why.
  await page.goto("/leaderboard/places?by=state");
  await expect(page.getByRole("region", { name: "Your state" })).toContainText(
    "Maharashtra joins this ranking once one more player"
  );

  await page
    .getByRole("navigation", { name: "Rank places by" })
    .getByRole("link", { name: /Colleges/ })
    .click();
  await expect(
    page.getByRole("region", { name: "Your college" })
  ).toContainText("Add your college in Settings");
});

// On a phone the board tabs and the place switcher stay in view, the filters
// fold into a drawer behind a one-line summary, and nothing makes the page
// scroll sideways.
test("on a phone the filters sit in a drawer", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/leaderboard?country=IN&region=Gujarat");

  await expect(boardTab(page, "State")).toBeVisible();
  await expect(page.getByLabel("Switch state")).toBeVisible();
  await expect(
    page.getByText("Overall, All time, All languages", { exact: true })
  ).toBeVisible();
  const rankBy = page.getByRole("button", { name: /^Rank by/ });
  await expect(rankBy).toBeHidden();
  await page.getByRole("button", { name: "Filters" }).click();
  await expect(rankBy).toBeVisible();

  const overflow = await page.evaluate(
    () => document.documentElement.scrollWidth - window.innerWidth
  );
  expect(overflow).toBeLessThanOrEqual(0);
});
