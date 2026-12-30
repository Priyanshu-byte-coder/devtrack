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
      screen.getByRole("link", { name: "Sign up with GitHub" })
    ).toHaveAttribute("href", SIGN_IN_HREF);
  });

  it("opens our own sign-in page in demo mode", () => {
    vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "true");

    render(<HeroSignInCta />);

    expect(
      screen.getByRole("link", { name: "Sign up with GitHub" })
    ).toHaveAttribute("href", "/auth/signin");
  });
});
