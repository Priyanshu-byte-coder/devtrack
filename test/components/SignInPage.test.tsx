import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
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
});
