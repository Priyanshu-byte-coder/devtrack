import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  cleanup,
  act,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import StreakAtRiskBanner from "../../src/components/StreakAtRiskBanner";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

const createStorage = (): Storage => {
  const values = new Map<string, string>();

  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => Array.from(values.keys())[index] ?? null,
    removeItem: (key) => values.delete(key),
    setItem: (key, value) => values.set(key, String(value)),
  };
};

describe("StreakAtRiskBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-25T21:00:00"));

    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: createStorage(),
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  const renderBanner = (
    lastCommitDate: string | null = "2026-11-24",
    currentStreak = 5,
    hasStreakFreeze = false,
    locale = "en",
    messages = enMessages
  ) =>
    render(
      <NextIntlClientProvider locale={locale} messages={messages}>
        <StreakAtRiskBanner
          lastCommitDate={lastCommitDate}
          currentStreak={currentStreak}
          hasStreakFreeze={hasStreakFreeze}
        />
      </NextIntlClientProvider>
    );

  it("shows the banner after 8 PM when no commit was made today", () => {
    renderBanner();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("does not show the banner before 8 PM", () => {
    vi.setSystemTime(new Date("2026-11-25T19:59:00"));
    renderBanner();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not show the banner when the last commit was today", () => {
    renderBanner("2026-11-25");
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not show the banner when a streak freeze is active", () => {
    renderBanner("2026-11-24", 5, true);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("does not show the banner when the current streak is zero", () => {
    renderBanner("2026-11-24", 0);
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("persists dismissal for the rest of the day", () => {
    const { unmount } = renderBanner();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss banner" }));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(window.localStorage.getItem("streak-banner-dismissed-date")).toBe(
      "2026-11-25"
    );

    unmount();
    renderBanner();

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("allows the banner to appear again on the next day", () => {
    window.localStorage.setItem("streak-banner-dismissed-date", "2026-11-24");

    renderBanner();

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("does not crash when localStorage reads fail", () => {
    vi.spyOn(window.localStorage, "getItem").mockImplementation(() => {
      throw new Error("Storage unavailable");
    });

    renderBanner();

    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("still dismisses the banner when localStorage writes fail", () => {
    vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("Storage unavailable");
    });

    renderBanner();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss banner" }));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("shows Spanish text when the locale is Spanish", () => {
    renderBanner("2026-11-24", 5, false, "es", esMessages);

    expect(screen.getByRole("status")).toBeInTheDocument();
    expect(
      screen.getByText("Tienes una racha de 5 días. ¡No la rompas!")
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver racha" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Descartar aviso" })
    ).toBeInTheDocument();
  });

  it("includes browser timezone when fetching streak and freeze fallback data", async () => {
    const OriginalDateTimeFormat = Intl.DateTimeFormat;
    vi.spyOn(Intl, "DateTimeFormat").mockImplementation((...args) => {
      const instance = new OriginalDateTimeFormat(...args);
      if (args.length === 0) {
        vi.spyOn(instance, "resolvedOptions").mockReturnValue({
          ...instance.resolvedOptions(),
          timeZone: "America/Los_Angeles",
        });
      }
      return instance;
    });

    const fetchMock = vi.fn().mockImplementation((url: string) => {
      if (url.includes("/api/metrics/streak")) {
        return Promise.resolve({
          ok: true,
          json: () =>
            Promise.resolve({ lastCommitDate: "2026-11-24", current: 5 }),
        } as Response);
      }
      return Promise.resolve({
        ok: true,
        json: () => Promise.resolve({ hasFreeze: false }),
      } as Response);
    });
    vi.stubGlobal("fetch", fetchMock);

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <StreakAtRiskBanner />
      </NextIntlClientProvider>
    );

    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(screen.getByRole("status")).toBeInTheDocument();

    const expectedTz = "timezone=America%2FLos_Angeles";
    expect(fetchMock).toHaveBeenCalledWith(`/api/metrics/streak?${expectedTz}`);
    expect(fetchMock).toHaveBeenCalledWith(`/api/streak/freeze?${expectedTz}`);
  });
});
