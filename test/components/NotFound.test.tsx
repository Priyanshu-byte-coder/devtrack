import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import NotFound from "../../src/app/not-found";
import ProfileNotFound from "../../src/app/u/[username]/not-found";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
// The server wrapper only adds the request's nonce.
vi.mock("@/components/kart/KartScreen", async () => ({
  default: (await import("@/components/kart/Kart")).default,
}));

afterEach(cleanup);

describe("not found pages", () => {
  it("leads home, to the leaderboard or to a player", () => {
    const { container } = render(<NotFound />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Page not found" })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      "/"
    );
    expect(screen.getByRole("link", { name: "Leaderboard" })).toHaveAttribute(
      "href",
      "/leaderboard"
    );
    expect(screen.queryByRole("link", { name: "Dashboard" })).toBeNull();
    expect(
      screen.getByRole("textbox", { name: "Look up any developer" })
    ).toBeInTheDocument();
    expect(container.querySelector("bit-kart")).toHaveAttribute(
      "scene",
      "cliff"
    );
  });

  it("tells the owner of a private profile where to publish it", () => {
    render(<ProfileNotFound />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Profile not found" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Make it public" })
    ).toHaveAttribute("href", "/claim");
    expect(
      screen.getByRole("textbox", { name: "Look up any developer" })
    ).toBeInTheDocument();
  });
});
