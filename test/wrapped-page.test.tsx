import "@testing-library/jest-dom/vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getServerSession } from "@/lib/server-session";
import { generateMetadata, default as WrappedPage } from "@/app/wrapped/page";

const renderPage = async (year?: string | string[]) =>
  render(await WrappedPage({ searchParams: Promise.resolve({ year }) }));

vi.mock("@/lib/server-session", () => ({
  getServerSession: vi.fn(),
}));

vi.mock("@/lib/auth", () => ({ authOptions: {} }));

vi.mock("next-intl/server", () => ({
  getTranslations: async () => (key: string) => key,
}));

// Signed-out visitors are sent to sign-in on mount; jsdom can't navigate.
vi.mock("@/components/wrapped/WrappedSignInRedirect", () => ({
  default: ({ href }: { href: string }) => (
    <div data-testid="signin-redirect" data-href={href} />
  ),
}));

vi.mock("@/components/WrappedExperience", () => ({
  default: () => <div data-testid="wrapped-experience" />,
}));

vi.mock("@/components/Link", () => ({
  default: ({
    href,
    children,
    ...props
  }: React.AnchorHTMLAttributes<HTMLAnchorElement>) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

describe("WrappedPage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-06T12:00:00Z"));
    vi.mocked(getServerSession).mockResolvedValue(null);
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it("preserves a valid historical year in the landing page and sign-in callback", async () => {
    await renderPage("2024");

    expect(
      screen.getByRole("heading", { name: "GitHub Wrapped 2024" })
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: "See your 2024 recap" })
    ).toHaveAttribute(
      "href",
      "/auth/signin?callbackUrl=%2Fwrapped%3Fyear%3D2024"
    );
    expect(screen.getByTestId("signin-redirect")).toHaveAttribute(
      "data-href",
      "/auth/signin?callbackUrl=%2Fwrapped%3Fyear%3D2024"
    );
  });

  it.each([
    ["current supported year", "2026", "2026"],
    ["missing year", undefined, "2026"],
    ["empty year", "", "2026"],
    ["invalid year", "not-a-year", "2026"],
    ["unsupported earlier year", "2007", "2026"],
    ["unsupported future year", "2027", "2026"],
    ["repeated years", ["2024", "2025"], "2024"],
  ])(
    "uses the expected year for %s",
    async (_scenario, requested, expected) => {
      await renderPage(requested);

      expect(
        screen.getByRole("heading", { name: `GitHub Wrapped ${expected}` })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("link", { name: `See your ${expected} recap` })
      ).toHaveAttribute(
        "href",
        `/auth/signin?callbackUrl=${encodeURIComponent(
          `/wrapped?year=${expected}`
        )}`
      );
    }
  );

  it("keeps the existing signed-in experience", async () => {
    vi.mocked(getServerSession).mockResolvedValue({ githubId: "123" } as never);

    await renderPage("2024");

    expect(screen.getByTestId("wrapped-experience")).toBeInTheDocument();
    expect(screen.queryByTestId("signin-redirect")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: /GitHub Wrapped/ })
    ).not.toBeInTheDocument();
  });

  it("uses the requested year in metadata", async () => {
    const metadata = await generateMetadata({
      searchParams: Promise.resolve({ year: "2024" }),
    });

    expect(metadata.title).toBe("GitHub Wrapped 2024: your year in code");
    expect(metadata.description).toContain("for 2024");
  });
});
