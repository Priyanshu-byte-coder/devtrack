import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("@/components/Link", () => ({
  default: (props: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a {...props} />
  ),
}));

import YouCard from "@/components/leaderboard/YouCard";

const card = (props: Partial<React.ComponentProps<typeof YouCard>> = {}) =>
  render(
    <YouCard
      board="World"
      rank={null}
      ranks={[]}
      current={{}}
      hrefFor={() => "/leaderboard"}
      hasPlace={false}
      chase={null}
      wouldBe={null}
      {...props}
    />
  );

afterEach(cleanup);

describe("YouCard for a player with no rank", () => {
  it("counts for someone who just joined, without asking them to join", () => {
    card({ membership: "new" });
    expect(
      screen.getByRole("heading", { name: "Counting your year" })
    ).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: /Join/ })).toBeNull();
  });

  it("invites someone who isn't a member of the board", () => {
    card();
    expect(
      screen.getByRole("link", { name: "Join the leaderboard" })
    ).toHaveAttribute("href", "/claim");
  });

  it("keeps the filter message on a filtered board", () => {
    card({ filtered: true, membership: "new" });
    expect(
      screen.getByRole("heading", { name: "You aren't on this board" })
    ).toBeInTheDocument();
  });
});
