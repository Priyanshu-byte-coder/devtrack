import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";
import ThrottleBanner from "../../src/components/ThrottleBanner";

describe("ThrottleBanner", () => {
  const originalFetch = window.fetch;

  beforeEach(() => {
    // Not in jsdom.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    window.fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 429 }));
  });

  afterEach(() => {
    cleanup();
    window.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("renders translated banner after repeated 429 responses and squares off styling", async () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ThrottleBanner />
      </NextIntlClientProvider>
    );

    expect(screen.queryByRole("status")).not.toBeInTheDocument();

    await act(async () => {
      await window.fetch("/api/metrics");
      await window.fetch("/api/metrics");
      await window.fetch("/api/metrics");
    });

    const banner = screen.getByRole("status");
    expect(banner).toHaveTextContent(
      enMessages.dashboard.throttleBanner.message
    );
    expect(banner.className).not.toMatch(/rounded-|shadow-/);

    const dismissButton = screen.getByRole("button", {
      name: enMessages.dashboard.throttleBanner.dismissAria,
    });
    expect(dismissButton.className).not.toMatch(/rounded-|shadow-/);

    fireEvent.click(dismissButton);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("renders Spanish translations when locale is es", async () => {
    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <ThrottleBanner />
      </NextIntlClientProvider>
    );

    await act(async () => {
      await window.fetch("/api/metrics");
      await window.fetch("/api/metrics");
      await window.fetch("/api/metrics");
    });

    expect(screen.getByRole("status")).toHaveTextContent(
      esMessages.dashboard.throttleBanner.message
    );
    expect(
      screen.getByRole("button", {
        name: esMessages.dashboard.throttleBanner.dismissAria,
      })
    ).toBeInTheDocument();
  });
});
