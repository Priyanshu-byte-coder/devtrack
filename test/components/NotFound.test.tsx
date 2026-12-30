import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import NotFound from "../../src/app/not-found";
import ProfileNotFound from "../../src/app/u/[username]/not-found";

// The server wrapper only adds the request's nonce.
vi.mock("@/components/kart/KartScreen", async () => ({
  default: (await import("@/components/kart/Kart")).default,
}));

describe("not found pages", () => {
  it("leads home, or to the dashboard", () => {
    const { container } = render(<NotFound />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Page not found" })
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Home" })).toHaveAttribute(
      "href",
      "/"
    );
    expect(screen.getByRole("link", { name: "Dashboard" })).toHaveAttribute(
      "href",
      "/dashboard"
    );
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
    expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
      "href",
      "/dashboard/settings"
    );
  });
});
