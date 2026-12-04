import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import { ThemeProvider } from "@/components/ThemeContext";

import BackToTopButton from "../../src/components/BackToTopButton";
import ThemeToggle from "../../src/components/ThemeToggle";
import NotificationBell from "../../src/components/NotificationBell";

const mockNotifications = {
  notifications: [],
  unreadCount: 0,
};

function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

function renderWithProviders(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      <ThemeProvider>{ui}</ThemeProvider>
    </NextIntlClientProvider>
  );
}

describe("Icon-only button accessibility", () => {
  beforeEach(() => {
    // jsdom does not implement matchMedia; ThemeProvider relies on it.
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify(mockNotifications), {
          status: 200,
          headers: { "content-type": "application/json" },
        })
      )
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  describe("BackToTopButton", () => {
    it("announces an accessible name for the icon-only scroll-to-top button", () => {
      Object.defineProperty(window, "scrollY", { value: 400, writable: true });
      render(<BackToTopButton />);
      fireEvent.scroll(window);

      const button = screen.getByRole("button", { name: "Back to top" });
      expect(button).toBeInTheDocument();
      // The icon is decorative only.
      expect(button.querySelector("svg")?.getAttribute("aria-hidden")).toBe(
        "true"
      );
    });

    it("still scrolls to top when clicked (functionality unchanged)", () => {
      const scrollTo = vi
        .spyOn(window, "scrollTo")
        .mockImplementation(() => {});
      Object.defineProperty(window, "scrollY", { value: 400, writable: true });
      render(<BackToTopButton />);
      fireEvent.scroll(window);

      const button = screen.getByRole("button", { name: "Back to top" });
      fireEvent.click(button);

      expect(scrollTo).toHaveBeenCalledWith({ top: 0, behavior: "smooth" });
      scrollTo.mockRestore();
    });
  });

  describe("ThemeToggle (compact)", () => {
    it("announces an accessible name for the icon-only theme picker", () => {
      renderWithProviders(<ThemeToggle variant="compact" />);

      const button = screen.getByRole("button", { name: "Choose theme" });
      expect(button).toBeInTheDocument();
      expect(button).toHaveAttribute("aria-haspopup", "menu");
    });

    it("toggles the theme menu while keeping its accessible name", () => {
      renderWithProviders(<ThemeToggle variant="compact" />);

      const button = screen.getByRole("button", { name: "Choose theme" });
      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "true");

      fireEvent.click(button);
      expect(button).toHaveAttribute("aria-expanded", "false");
    });
  });

  describe("NotificationBell", () => {
    it("announces an accessible name for the icon-only notification bell", async () => {
      renderWithIntl(<NotificationBell />);

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Notifications" })
        ).toBeInTheDocument();
      });
    });

    it("renders the close button with an accessible name once opened", async () => {
      renderWithIntl(<NotificationBell />);

      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Notifications" }));
      });

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Close notifications" })
        ).toBeInTheDocument();
      });

      await act(async () => {
        fireEvent.click(
          screen.getByRole("button", { name: "Close notifications" })
        );
      });

      await waitFor(() => {
        expect(
          screen.getByRole("button", { name: "Notifications" })
        ).toBeInTheDocument();
      });
    });
  });
});
