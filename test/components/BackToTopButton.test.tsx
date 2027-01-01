import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import BackToTopButton from "../../src/components/BackToTopButton";
import en from "../../messages/en.json";

const renderButton = () =>
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <BackToTopButton />
    </NextIntlClientProvider>
  );

describe("BackToTopButton", () => {
  beforeEach(() => {
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should not render the button initially when scroll Y is 0", () => {
    renderButton();
    expect(
      screen.queryByRole("button", { name: "Back to top" })
    ).not.toBeInTheDocument();
  });

  it("should render the button when scroll Y is greater than 300", async () => {
    // Mock window scrollY and document height to trigger visibility
    Object.defineProperty(window, "scrollY", { value: 400, writable: true });

    renderButton();

    // Simulate scroll event
    fireEvent.scroll(window);

    const button = screen.getByRole("button", { name: "Back to top" });
    expect(button).toBeInTheDocument();
  });

  it("should call window.scrollTo when clicked", () => {
    Object.defineProperty(window, "scrollY", { value: 400, writable: true });
    renderButton();
    fireEvent.scroll(window);

    const button = screen.getByRole("button", { name: "Back to top" });
    fireEvent.click(button);

    expect(window.scrollTo).toHaveBeenCalledWith({
      top: 0,
      behavior: "smooth",
    });
  });

  it("should call window.scrollTo when Enter or Space is pressed on the button", () => {
    Object.defineProperty(window, "scrollY", { value: 400, writable: true });
    renderButton();
    fireEvent.scroll(window);

    const button = screen.getByRole("button", { name: "Back to top" });

    // Test Enter key
    fireEvent.keyDown(button, { key: "Enter" });
    expect(window.scrollTo).toHaveBeenCalledTimes(1);

    // Test Space key
    fireEvent.keyDown(button, { key: " " });
    expect(window.scrollTo).toHaveBeenCalledTimes(2);
  });

  it("fills up with the scroll position, without waiting for a render", () => {
    vi.spyOn(document.documentElement, "scrollHeight", "get").mockReturnValue(
      window.innerHeight + 1000
    );
    Object.defineProperty(window, "scrollY", { value: 400, writable: true });
    const { container } = renderButton();
    fireEvent.scroll(window);

    const fill = container.querySelector<HTMLElement>(".back-to-top__fill")!;
    expect(fill.style.getPropertyValue("--progress")).toBe("0.4");

    window.scrollY = 1000;
    fireEvent.scroll(window);
    expect(fill.style.getPropertyValue("--progress")).toBe("1");
  });

  it("goes away again near the top", () => {
    Object.defineProperty(window, "scrollY", { value: 400, writable: true });
    renderButton();
    fireEvent.scroll(window);
    window.scrollY = 100;
    fireEvent.scroll(window);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });
});
