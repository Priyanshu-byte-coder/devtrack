import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import PublicGoalPage from "../../src/app/u/[username]/goals/[goalId]/page";

const mocks = vi.hoisted(() => ({
  userResult: { data: null as unknown, error: null as unknown },
  goalResult: { data: null as unknown, error: null as unknown },
}));

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: (table: string) => ({
      select: () => ({
        ilike: () => ({
          single: async () => mocks.userResult,
        }),
        eq: () => ({
          eq: () => ({
            eq: () => ({
              single: async () =>
                table === "goals" ? mocks.goalResult : mocks.userResult,
            }),
          }),
        }),
      }),
    }),
  },
}));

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

describe("PublicGoalPage", () => {
  beforeEach(() => {
    mocks.userResult = {
      data: { id: "user-1", github_login: "octocat-long-handle" },
      error: null,
    };
    mocks.goalResult = {
      data: {
        id: "goal-1",
        user_id: "user-1",
        title: "ShipOneHundredCleanAccessibleCommitsWithoutBreakingLayouts",
        target: 100,
        current: 40,
        unit: "commits",
        recurrence: "weekly",
        deadline: "2026-12-31T00:00:00Z",
        is_public: true,
      },
      error: null,
    };
  });

  afterEach(() => {
    cleanup();
  });

  it("renders public goal card in arcade styling without rounded corners or shadows", async () => {
    const ui = await PublicGoalPage({
      params: Promise.resolve({
        username: "octocat-long-handle",
        goalId: "goal-1",
      }),
    });
    const { container } = render(ui);

    const html = container.innerHTML;
    expect(html).not.toMatch(/\brounded-/);
    expect(html).not.toMatch(/\bshadow-/);
    expect(html).not.toMatch(/\bbg-gradient-/);

    const card = container.querySelector(".px-frame");
    expect(card).toBeInTheDocument();
    expect(card?.className).toContain("bg-[var(--card)]");

    const heading = screen.getByRole("heading", { level: 1 });
    expect(heading.className).toContain("font-pixel");
    expect(heading.className).toContain("uppercase");
    expect(heading.className).toContain("break-words");
    expect(heading.className).toContain("[overflow-wrap:anywhere]");

    expect(screen.getByText("Shared DevTrack Goal").className).toContain(
      "font-pixel"
    );
    expect(screen.getByText("Progress").className).toContain("font-pixel");
    expect(screen.getByText("Deadline").className).toContain("font-pixel");
    expect(screen.getByText("Recurrence").className).toContain("font-pixel");
    expect(screen.getByText("40%").className).toContain("font-pixel");

    const countText = screen.getByText("40 / 100 commits");
    expect(countText.className).not.toContain("font-pixel");

    const progressbar = screen.getByRole("progressbar", {
      name: "Goal progress",
    });
    expect(progressbar).toHaveAttribute("aria-valuenow", "40");
    expect(progressbar.firstElementChild).toHaveStyle({ width: "40%" });

    const profileLink = screen.getByRole("link", {
      name: "View public profile",
    });
    expect(profileLink).toHaveAttribute("href", "/u/octocat-long-handle");
    expect(profileLink.className).toContain("px-btn");
    expect(profileLink.className).toContain("px-btn-ghost");
    expect(profileLink.className).toContain("px-btn-sm");

    const ctaLink = screen.getByRole("link", { name: "Create your own goals" });
    expect(ctaLink).toHaveAttribute("href", "/");
    expect(ctaLink.className).toContain("px-btn");
    expect(ctaLink.className).toContain("px-btn-sm");
  });

  it("renders unavailable goal card with square arcade styling and px-btn link", async () => {
    mocks.goalResult = { data: null, error: { message: "Not found" } };

    const ui = await PublicGoalPage({
      params: Promise.resolve({ username: "octo cat", goalId: "missing" }),
    });
    const { container } = render(ui);

    const html = container.innerHTML;
    expect(html).not.toMatch(/\brounded-/);
    expect(html).not.toMatch(/\bshadow-/);

    const card = container.querySelector(".px-frame");
    expect(card).toBeInTheDocument();
    expect(card?.className).toContain("bg-[var(--card)]");

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Goal Not Available",
    });
    expect(heading.className).toContain("font-pixel");
    expect(heading.className).toContain("uppercase");

    const backLink = screen.getByRole("link", { name: "Back to profile" });
    expect(backLink).toHaveAttribute("href", "/u/octo%20cat");
    expect(backLink.className).toContain("px-btn");
    expect(backLink.className).toContain("px-btn-sm");
  });
});
