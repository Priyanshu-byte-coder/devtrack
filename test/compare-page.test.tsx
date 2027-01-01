import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import ComparePage, { generateMetadata } from "@/app/compare/page";

const mocks = vi.hoisted(() => ({ session: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/auth", () => ({ authOptions: {} }));
vi.mock("@/lib/server-session", () => ({ getServerSession: mocks.session }));
vi.mock("@/lib/leaderboard", () => ({
  getLeaderboardData: async () => null,
}));
vi.mock("@/components/compare/TowersStage", () => ({ default: () => null }));

async function open(vs?: string, githubLogin?: string) {
  mocks.session.mockResolvedValue(githubLogin ? { githubLogin } : null);
  render(await ComparePage({ searchParams: Promise.resolve({ vs }) }));
  return {
    title: screen.getByRole("heading", { level: 1 }),
    left: screen.getByLabelText("Player 1"),
    right: screen.getByLabelText("Player 2"),
  };
}

describe("/compare", () => {
  afterEach(cleanup);

  it("starts empty for guests", async () => {
    const page = await open();
    expect(page.title).toHaveTextContent("Compare developers");
    expect(page.left).toHaveValue("");
    expect(page.right).toHaveValue("");
  });

  it("names the opponent from ?vs= and fills in the signed-in player", async () => {
    const page = await open("octocat", "ann");
    expect(page.title).toHaveTextContent("Challenge @octocat");
    expect(page.left).toHaveValue("ann");
    expect(page.right).toHaveValue("octocat");
  });

  it("doesn't put a player up against themselves", async () => {
    const page = await open("Ann", "ann");
    expect(page.left).toHaveValue("");
  });

  it("ignores a ?vs= that isn't a username", async () => {
    const page = await open("<b>hi</b>");
    expect(page.title).toHaveTextContent("Compare developers");
    expect(
      await generateMetadata({ searchParams: Promise.resolve({ vs: "a b" }) })
    ).toMatchObject({ title: "Compare GitHub profiles" });
  });

  it("titles the tab after the opponent, on the same canonical page", async () => {
    expect(
      await generateMetadata({
        searchParams: Promise.resolve({ vs: "octocat" }),
      })
    ).toMatchObject({
      title: "Challenge @octocat",
      alternates: { canonical: "/compare" },
    });
  });
});
