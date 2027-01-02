import React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import en from "../messages/en.json";
import AccountMenu from "@/components/shell/AccountMenu";

const mocks = vi.hoisted(() => ({ session: {} as object }));

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: mocks.session, status: "authenticated" }),
  signOut: vi.fn(),
}));

const renderMenu = (session: object) => {
  mocks.session = session;
  render(
    <NextIntlClientProvider locale="en" messages={en}>
      <AccountMenu publicLogin={null} />
    </NextIntlClientProvider>
  );
};
const adminLink = () =>
  screen.queryByRole("link", { name: "Admin", hidden: true });

afterEach(cleanup);

describe("the account menu's Admin link", () => {
  it("is there for admins", () => {
    renderMenu({ githubLogin: "boss", isAdmin: true });
    expect(adminLink()?.getAttribute("href")).toBe("/admin");
  });

  it("is not there for anyone else", () => {
    renderMenu({ githubLogin: "player" });
    expect(adminLink()).toBeNull();
  });
});
