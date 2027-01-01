import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import HeroSignInCta from "../../src/components/landing/arcade/HeroSignInCta";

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

describe("HeroSignInCta", () => {
  it("links to the sign-in page, then the dashboard", () => {
    render(<HeroSignInCta />);

    expect(
      screen.getByRole("link", { name: "Sign up with GitHub" })
    ).toHaveAttribute("href", "/auth/signin?callbackUrl=%2Fdashboard");
  });
});
