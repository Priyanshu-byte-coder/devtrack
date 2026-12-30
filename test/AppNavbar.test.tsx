import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import es from "../messages/es.json";
import AppNavbar from "@/components/AppNavbar";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: null, status: "unauthenticated" }),
}));

vi.mock("next/navigation", () => ({
  // Not the landing page: the new design has no theme switch.
  usePathname: () => "/guides",
}));

vi.mock("@/components/ThemeToggle", () => ({
  default: () => null,
}));

vi.mock("@/components/landing/arcade/DevLookup", () => ({
  default: () => null,
}));

function renderNavbar(locale: string, messages: Record<string, unknown>) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <AppNavbar />
    </NextIntlClientProvider>
  );
}

function openMenu(messages: typeof en) {
  fireEvent.click(
    screen.getByRole("button", { name: messages.navigation.openMenu })
  );
  return screen.getByRole("dialog").textContent ?? "";
}

describe("AppNavbar mobile menu", () => {
  afterEach(() => {
    cleanup();
  });

  it.each([
    ["en", en],
    ["es", es],
  ] as const)("shows every label in the %s locale", (locale, messages) => {
    renderNavbar(locale, messages);
    const menu = messages.navigation.mobileMenu;
    const text = openMenu(messages);

    expect(text).toContain(menu.selectStage);
    for (const stage of Object.values(menu.stages)) {
      expect(text).toContain(stage.label);
      expect(text).toContain(stage.blurb);
    }
    expect(text).toContain(menu.signInWithGitHub);
    expect(text).toContain(menu.theme);
    expect(text).toContain(menu.starOnGitHub);
    expect(
      screen.getByRole("button", { name: messages.navigation.closeMenu })
        .textContent
    ).toBe(menu.closeButton);
  });

  it("does not fall back to English in Spanish", () => {
    renderNavbar("es", es);
    const text = openMenu(es);

    expect(text).toContain("Elige un nivel");
    expect(text).not.toContain("Select stage");
    expect(text).not.toContain("Sign in with GitHub");
    expect(text).not.toContain("Star on GitHub");
    expect(text).not.toContain("Global ranks");
  });
});
