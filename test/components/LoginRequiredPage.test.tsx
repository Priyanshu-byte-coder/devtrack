import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { signIn } from "next-auth/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LoginRequiredPage from "../../src/app/login-required/page";

vi.mock("next-auth/react", () => ({
  signIn: vi.fn(),
}));

describe("LoginRequiredPage & GithubSignInButton", () => {
  beforeEach(() => {
    vi.mocked(signIn).mockReset();
  });

  afterEach(() => {
    cleanup();
  });

  it("renders arcade styling without rounded corners, shadows, or gradients", () => {
    const { container } = render(<LoginRequiredPage />);

    const html = container.innerHTML;
    expect(html).not.toMatch(/\brounded-/);
    expect(html).not.toMatch(/\bshadow-/);
    expect(html).not.toMatch(/\bbg-gradient-/);
    expect(html).not.toMatch(/\bblur-/);

    const card = container.querySelector(".px-frame");
    expect(card).toBeInTheDocument();
    expect(card?.className).toContain("bg-[var(--card)]");

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Unlock DevTrack Features",
    });
    expect(heading.className).toContain("font-pixel");
    expect(heading.className).toContain("uppercase");

    const bodyParagraph = screen.getByText(/Sign in with your GitHub account/i);
    expect(bodyParagraph.className).not.toContain("font-pixel");

    const button = screen.getByRole("button", {
      name: /Continue with GitHub/i,
    });
    expect(button.className).toContain("px-btn");

    const projectLink = screen.getByRole("link", {
      name: /View project on GitHub/i,
    });
    expect(projectLink).toHaveAttribute(
      "href",
      "https://github.com/Priyanshu-byte-coder/devtrack"
    );
  });

  it("preserves GitHub sign-in trigger and loading state", async () => {
    const deferred = Promise.withResolvers<undefined>();
    vi.mocked(signIn).mockReturnValueOnce(deferred.promise);

    render(<LoginRequiredPage />);

    const button = screen.getByRole("button", {
      name: /Continue with GitHub/i,
    });
    fireEvent.click(button);

    expect(signIn).toHaveBeenCalledWith("github", {
      callbackUrl: "/dashboard",
    });
    expect(button).toBeDisabled();
    expect(button).toHaveTextContent("Redirecting…");

    // Duplicate click while loading is ignored.
    fireEvent.click(button);
    expect(signIn).toHaveBeenCalledTimes(1);

    deferred.resolve(undefined);
  });

  it("re-enables button if signIn rejects", async () => {
    const consoleError = vi
      .spyOn(console, "error")
      .mockImplementation(() => {});
    vi.mocked(signIn).mockRejectedValueOnce(new Error("Auth failed"));

    try {
      render(<LoginRequiredPage />);

      const button = screen.getByRole("button", {
        name: /Continue with GitHub/i,
      });
      fireEvent.click(button);

      await waitFor(() => {
        expect(button).toBeEnabled();
      });
      expect(button).toHaveTextContent("Continue with GitHub");
    } finally {
      consoleError.mockRestore();
    }
  });
});
