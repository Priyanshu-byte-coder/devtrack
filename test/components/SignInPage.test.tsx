import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";
import SignInPage from "../../src/app/auth/signin/page";

const mockGet = vi.fn<(key: string) => string | null>(() => null);

vi.mock("next/navigation", () => ({
  useSearchParams: () => ({ get: mockGet }),
}));

vi.mock("next-auth/react", () => ({
  signIn: vi.fn(),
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

vi.mock("@/components/buddy/PixelSprite", () => ({
  default: () => <span data-testid="pixel-sprite" />,
}));

vi.mock("@/components/pixel/PixelArt", () => ({
  default: () => <span data-testid="pixel-art" />,
}));

describe("SignInPage", () => {
  beforeEach(() => {
    mockGet.mockReset();
    mockGet.mockReturnValue(null);
  });

  it("renders translated copy in English", () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <SignInPage />
      </NextIntlClientProvider>
    );

    expect(screen.getByText("Press start")).toBeInTheDocument();
    expect(screen.getByText("Continue with GitHub")).toBeInTheDocument();
    expect(screen.getByText("How sign-in works")).toBeInTheDocument();
  });

  it("renders translated copy and ?error= message in Spanish", () => {
    mockGet.mockImplementation((key) =>
      key === "error" ? "AccessDenied" : null
    );

    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <SignInPage />
      </NextIntlClientProvider>
    );

    expect(screen.getByText("Pulsa Start")).toBeInTheDocument();
    expect(screen.getByText("Continuar con GitHub")).toBeInTheDocument();
    expect(screen.getByRole("alert")).toHaveTextContent(
      esMessages.auth.accessDeniedError
    );
  });

  it("shows no error when NextAuth passes the provider id as ?error=github", () => {
    // Every "Sign in" link GETs /api/auth/signin/github, which NextAuth
    // answers with /auth/signin?callbackUrl=…&error=github.
    mockGet.mockImplementation((key) => (key === "error" ? "github" : null));

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <SignInPage />
      </NextIntlClientProvider>
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("signs in back to the page in ?callbackUrl=, and only to this site", async () => {
    const { signIn } = await import("next-auth/react");
    const signInMock = vi.mocked(signIn);
    signInMock.mockResolvedValue(undefined as never);
    const origin = window.location.origin;
    const cases: Array<[string | null, string]> = [
      ["/wrapped?year=2026", "/wrapped?year=2026"],
      [`${origin}/wrapped`, "/wrapped"],
      ["https://evil.example/steal", "/dashboard"],
      ["//evil.example", "/dashboard"],
      [null, "/dashboard"],
    ];

    for (const [callbackUrl, expected] of cases) {
      signInMock.mockClear();
      mockGet.mockImplementation((key) =>
        key === "callbackUrl" ? callbackUrl : null
      );
      const { unmount } = render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <SignInPage />
        </NextIntlClientProvider>
      );
      fireEvent.click(
        screen.getByRole("button", { name: "Sign in with GitHub" })
      );
      await waitFor(() => expect(signInMock).toHaveBeenCalled());
      expect(signInMock.mock.calls[0][1]).toMatchObject({
        callbackUrl: expected,
      });
      unmount();
    }
  });

  describe("in demo mode (pnpm dev:demo)", () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it("shows a demo-mode notice in place of the GitHub button", () => {
      vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "true");

      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <SignInPage />
        </NextIntlClientProvider>
      );

      expect(screen.getByRole("status")).toHaveTextContent(
        "Demo mode: sign-in is off"
      );
      expect(
        screen.getByRole("link", { name: "Explore the leaderboard" })
      ).toHaveAttribute("href", "/leaderboard");
      expect(
        screen.queryByRole("button", { name: "Sign in with GitHub" })
      ).not.toBeInTheDocument();
    });

    it("shows the notice, not the OAuth error banner, after a failed attempt", () => {
      vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "true");
      mockGet.mockImplementation((key) => (key === "error" ? "github" : null));

      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <SignInPage />
        </NextIntlClientProvider>
      );

      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent(
        "Demo mode: sign-in is off"
      );
    });

    it("keeps the GitHub button when the flag is anything but 'true'", () => {
      vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "false");

      render(
        <NextIntlClientProvider locale="en" messages={enMessages}>
          <SignInPage />
        </NextIntlClientProvider>
      );

      expect(
        screen.getByRole("button", { name: "Sign in with GitHub" })
      ).toBeInTheDocument();
      expect(screen.queryByRole("status")).not.toBeInTheDocument();
    });

    it("translates the notice", () => {
      vi.stubEnv("NEXT_PUBLIC_DEVTRACK_DEMO", "true");

      render(
        <NextIntlClientProvider locale="es" messages={esMessages}>
          <SignInPage />
        </NextIntlClientProvider>
      );

      expect(screen.getByRole("status")).toHaveTextContent(
        esMessages.auth.demoModeHeading
      );
    });
  });
});
