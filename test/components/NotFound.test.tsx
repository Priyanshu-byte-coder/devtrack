import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import NotFound from "../../src/app/not-found";

vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    className,
  }: {
    href: string;
    children: React.ReactNode;
    className?: string;
  }) => (
    <a href={href} className={className}>
      {children}
    </a>
  ),
}));

describe("NotFound page", () => {
  it("renders arcade styling without rounded controls or horizontal overflow", () => {
    const { container } = render(<NotFound />);

    const main = container.querySelector("main");
    expect(main).toHaveClass("overflow-x-clip");

    const frame = container.querySelector(".px-frame");
    expect(frame).toBeInTheDocument();

    const heading404 = screen.getByRole("heading", { level: 1, name: "404" });
    expect(heading404).toHaveClass("font-pixel");

    const subtitle = screen.getByRole("heading", {
      level: 2,
      name: /oops! this page doesn't exist\./i,
    });
    expect(subtitle).toHaveClass("font-pixel");

    const dashboardLink = screen.getByRole("link", {
      name: /go back to dashboard/i,
    });
    expect(dashboardLink).toHaveAttribute("href", "/dashboard");
    expect(dashboardLink).toHaveClass("px-btn");

    const homeLink = screen.getByRole("link", { name: /go home/i });
    expect(homeLink).toHaveAttribute("href", "/");
    expect(homeLink).toHaveClass("px-btn", "px-btn-ghost");

    const allClassNames = Array.from(container.querySelectorAll("*"))
      .map((el) => el.getAttribute("class") ?? "")
      .join(" ");
    expect(allClassNames).not.toMatch(/\brounded-/);
    expect(allClassNames).not.toMatch(/\bbg-gradient-/);
    expect(allClassNames).not.toMatch(/\bshadow-/);
  });
});
