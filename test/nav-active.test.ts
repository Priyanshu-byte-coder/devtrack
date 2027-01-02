import { describe, expect, it } from "vitest";
import { APP_NAV, isNavItemActive } from "@/components/shell/nav";

const item = (href: string) =>
  APP_NAV.flatMap((section) => section.items).find((i) => i.href === href)!;
const activeNavItem = (pathname: string) =>
  APP_NAV.flatMap((section) => section.items).find((i) =>
    isNavItemActive(i, pathname)
  );

describe("menu highlight", () => {
  it("marks Places, not Leaderboard, on the places board", () => {
    expect(
      isNavItemActive(item("/leaderboard/places"), "/leaderboard/places")
    ).toBe(true);
    expect(isNavItemActive(item("/leaderboard"), "/leaderboard/places")).toBe(
      false
    );
    expect(activeNavItem("/leaderboard/places")?.key).toBe("places");
  });

  it("still marks Leaderboard on the player board", () => {
    expect(activeNavItem("/leaderboard")?.key).toBe("leaderboard");
    expect(isNavItemActive(item("/leaderboard/places"), "/leaderboard")).toBe(
      false
    );
  });

  it("keeps sub-pages on their own item", () => {
    expect(activeNavItem("/dashboard/repo-health")?.key).toBe("repositories");
    expect(activeNavItem("/dashboard")?.key).toBe("hq");
  });
});
