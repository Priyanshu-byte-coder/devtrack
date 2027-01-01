import { fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import RestoreTheme from "@/components/theme/RestoreTheme";
import ThemeSwitch from "@/components/theme/ThemeSwitch";
import messages from "../../messages/en.json";

const show = () =>
  render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <ThemeSwitch />
    </NextIntlClientProvider>
  );

describe("ThemeSwitch", () => {
  beforeEach(() => {
    localStorage.clear();
    document.documentElement.dataset.theme = "dark";
    // No wave: that needs a real browser.
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
  });

  it("switches the page to day and back, and remembers it", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Switch to day" }));
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.className).not.toContain("dark");
    expect(localStorage.getItem("theme")).toBe("light");

    fireEvent.click(screen.getByRole("button", { name: "Switch to night" }));
    expect(document.documentElement.dataset.theme).toBe("dark");
    expect(document.documentElement.className).toContain("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
  });

  it("puts day back when the page was built without the head script", () => {
    localStorage.setItem("theme", "light");
    document.documentElement.className = "dark";
    render(<RestoreTheme />);
    expect(document.documentElement.dataset.theme).toBe("light");
    expect(document.documentElement.className).not.toContain("dark");
  });

  it("follows a switch made in another tab", () => {
    show();
    fireEvent(
      window,
      new StorageEvent("storage", { key: "theme", newValue: "light" })
    );
    expect(
      screen.getByRole("button", { name: "Switch to night" })
    ).toBeTruthy();
  });
});
