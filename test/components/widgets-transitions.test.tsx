import { describe, it, expect } from "vitest";
import React from "react";
import { fireEvent, render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import OfflineBanner from "@/components/OfflineBanner";
import en from "../../messages/en.json";

describe("Widgets and Pages Transitions Audit (Issue #3677 Part 3)", () => {
  it("renders OfflineBanner without transition-all when offline", () => {
    const { container } = render(
      <NextIntlClientProvider locale="en" messages={en}>
        <OfflineBanner />
      </NextIntlClientProvider>
    );
    fireEvent(window, new Event("offline"));
    expect(container.querySelector(".offline-pill")).toBeTruthy();
    expect(container.querySelector(".transition-all")).toBeNull();
  });
});
