import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import HeroSignInCta from "../../src/components/landing/arcade/HeroSignInCta";
import { SIGN_IN_HREF } from "../../src/components/landing/arcade/types";

vi.mock("@/components/Link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
    [key: string]: unknown;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("HeroSignInCta", () => {
  it("links to GitHub sign-in outside demo mode", () => {
    render(<HeroSignInCta />);

    expect(
      screen.getByRole("link", { name: "Sign in with GitHub" })
    ).toHaveAttribute("href", SIGN_IN_HREF);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("swaps sign-in for the leaderboard and a notice in demo mode", () => {
    vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "true");

    render(<HeroSignInCta />);

    expect(
      screen.queryByRole("link", { name: /sign in with github/i })
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "Explore the leaderboard" })
    ).toHaveAttribute("href", "/leaderboard");
    expect(screen.getByRole("status")).toHaveTextContent(
      "Demo mode: sign-in is off"
    );
  });
});
