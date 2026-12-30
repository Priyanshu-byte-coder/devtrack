import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import es from "../messages/es.json";
import AppNavbar from "@/components/AppNavbar";

const mocks = vi.hoisted(() => ({
  pathname: "/guides",
  session: { data: null as object | null, status: "unauthenticated" },
}));

vi.mock("next-auth/react", () => ({ useSession: () => mocks.session }));

vi.mock("next/navigation", () => ({ usePathname: () => mocks.pathname }));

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

    for (const stage of Object.values(menu.stages)) {
      expect(text).toContain(stage.label);
      expect(text).toContain(stage.blurb);
    }
    expect(text).toContain(messages.navigation.signInCta);
    expect(text).toContain(menu.starOnGitHub);
    expect(
      screen.getByRole("button", { name: messages.navigation.closeMenu })
        .textContent
    ).toBe(menu.closeButton);
  });

  it("does not fall back to English in Spanish", () => {
    renderNavbar("es", es);
    const text = openMenu(es);

    expect(text).not.toContain("Sign in with GitHub");
    expect(text).not.toContain("Star on GitHub");
    expect(text).not.toContain("Global ranks");
  });
});

describe("AppNavbar sign-in link", () => {
  afterEach(() => {
    cleanup();
    mocks.pathname = "/guides";
    mocks.session = { data: null, status: "unauthenticated" };
    window.history.replaceState(null, "", "/");
  });

  function signInLinks(pathname: string) {
    mocks.pathname = pathname;
    renderNavbar("en", en);
    return screen
      .getAllByRole("link", { name: "Sign in" })
      .map((link) => link.getAttribute("href"));
  }

  it.each([
    ["/leaderboard", "%2Fleaderboard"],
    ["/compare/ann-vs-bob", "%2Fcompare%2Fann-vs-bob"],
    ["/u/octocat", "%2Fclaim"],
    ["/wrapped", "%2Fwrapped"],
  ])("on %s is in the header twice (desktop, phone)", (pathname, back) => {
    const href = `/auth/signin?callbackUrl=${back}`;
    expect(signInLinks(pathname)).toEqual([href, href]);
  });

  it("leaves the landing's phone header to the page's own button", () => {
    expect(signInLinks("/")).toEqual(["/auth/signin?callbackUrl=%2Fdashboard"]);
  });

  it("keeps where the sign-in page was going, on this site only", () => {
    window.history.replaceState(
      null,
      "",
      "/auth/signin?callbackUrl=%2Fclaim%3Flogin%3Dann"
    );
    expect(signInLinks("/auth/signin")[0]).toBe(
      "/auth/signin?callbackUrl=%2Fclaim%3Flogin%3Dann"
    );
    cleanup();
    window.history.replaceState(
      null,
      "",
      "/auth/signin?callbackUrl=//evil.example"
    );
    expect(signInLinks("/auth/signin")[0]).toBe(
      "/auth/signin?callbackUrl=%2Fdashboard"
    );
  });

  it.each([
    [`${window.location.origin}/claim?login=ann`, "%2Fclaim%3Flogin%3Dann"],
    ["https://evil.example/claim?login=ann", "%2Fdashboard"],
  ])("reads the full URL NextAuth leaves after an error: %s", (url, back) => {
    window.history.replaceState(
      null,
      "",
      `/auth/signin?callbackUrl=${encodeURIComponent(url)}&error=OAuthCallback`
    );
    const href = `/auth/signin?callbackUrl=${back}`;
    expect(signInLinks("/auth/signin")).toEqual([href, href]);
  });

  it("is replaced by the dashboard once signed in", () => {
    mocks.session = { data: { user: {} }, status: "authenticated" };
    mocks.pathname = "/u/octocat";
    renderNavbar("en", en);
    expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
    expect(screen.getByRole("link", { name: "Open dashboard" })).toHaveProperty(
      "pathname",
      "/dashboard"
    );
  });
});
