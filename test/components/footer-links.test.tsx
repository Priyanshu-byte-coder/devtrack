import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import Footer from "@/components/Footer";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ status: "unauthenticated" }),
}));

describe("Footer social links", () => {
  it("points only at the project's own accounts, in order", () => {
    const { container } = render(<Footer />);
    const social = container.querySelector<HTMLElement>(".ft-social")!;

    expect(
      within(social)
        .getAllByRole("link")
        .map((a) => [a.getAttribute("aria-label"), a.getAttribute("href")])
    ).toEqual([
      ["GitHub", "https://github.com/Priyanshu-byte-coder/devtrack"],
      ["LinkedIn", "https://www.linkedin.com/company/devtrack-live"],
      ["Discord", "https://discord.gg/zpWbS2Aajs"],
      ["WhatsApp", "https://chat.whatsapp.com/GhFkhp12iPyL80XST2jwZs"],
      ["Email", "mailto:contact@devtrack.live"],
    ]);
    expect(screen.queryByLabelText("Portfolio")).not.toBeInTheDocument();
  });
});
