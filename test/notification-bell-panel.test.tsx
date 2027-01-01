import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import NotificationBell from "@/components/NotificationBell";

vi.mock("@/hooks/useNotifications", () => ({
  useNotifications: () => ({
    data: {
      notifications: [
        {
          id: "n1",
          type: "streak",
          message: "You are on a 5-day streak",
          read: false,
          created_at: new Date().toISOString(),
        },
      ],
      unreadCount: 0,
    },
    loading: false,
    error: null,
    refetch: async () => {},
  }),
}));

function renderBell() {
  return render(
    <NextIntlClientProvider locale="en" messages={en}>
      <NotificationBell />
    </NextIntlClientProvider>
  );
}

function bellButton() {
  return screen.getByRole("button", {
    name: en.navigation.notifications.bellAria,
  });
}

describe("NotificationBell panel", () => {
  afterEach(() => {
    cleanup();
  });

  it("tells assistive tech whether the panel is open", () => {
    renderBell();
    const bell = bellButton();

    expect(bell.getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(bell);

    expect(bell.getAttribute("aria-expanded")).toBe("true");
  });

  it("closes on Escape and gives focus back to the bell", () => {
    renderBell();
    const bell = bellButton();
    const { title } = en.navigation.notifications;

    fireEvent.click(bell);
    expect(screen.getByText(title)).toBeTruthy();

    fireEvent.keyDown(document, { key: "Escape" });

    expect(screen.queryByText(title)).toBeNull();
    expect(document.activeElement).toBe(bell);
  });
});
