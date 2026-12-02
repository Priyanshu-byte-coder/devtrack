import React from "react";
import { act, renderHook } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import en from "../messages/en.json";
import es from "../messages/es.json";
import hi from "../messages/hi.json";
import { useMinutesAgo } from "@/hooks/useMinutesAgo";

const messagesByLocale = { en, es, hi } as const;

function makeWrapper(locale: keyof typeof messagesByLocale = "en") {
  return function Wrapper({ children }: { children: React.ReactNode }) {
    return (
      <NextIntlClientProvider
        locale={locale}
        messages={messagesByLocale[locale]}
      >
        {children}
      </NextIntlClientProvider>
    );
  };
}

describe("useMinutesAgo", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-11-30T12:00:00.000Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("returns null when lastUpdated is null", () => {
    const { result } = renderHook(() => useMinutesAgo(null), {
      wrapper: makeWrapper("en"),
    });

    expect(result.current).toBeNull();
  });

  it("updates every minute and resets when lastUpdated changes", () => {
    const initial = new Date("2026-11-30T12:00:00.000Z");
    const { result, rerender } = renderHook(
      ({ date }: { date: Date | null }) => useMinutesAgo(date),
      {
        initialProps: { date: initial },
        wrapper: makeWrapper("en"),
      }
    );

    expect(result.current).toBe("Updated just now");

    act(() => {
      vi.advanceTimersByTime(59_000);
    });
    expect(result.current).toBe("Updated just now");

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(result.current).toBe("Updated 1 min ago");

    act(() => {
      vi.advanceTimersByTime(4 * 60_000);
    });
    expect(result.current).toBe("Updated 5 min ago");

    const refreshed = new Date(Date.now());
    rerender({ date: refreshed });
    expect(result.current).toBe("Updated just now");
  });

  it("translates and formats minutes with the active locale", () => {
    const start = new Date("2026-11-30T12:00:00.000Z");
    const { result: esResult } = renderHook(() => useMinutesAgo(start), {
      wrapper: makeWrapper("es"),
    });
    expect(esResult.current).toBe("Actualizado recién");

    act(() => {
      vi.advanceTimersByTime(1_250 * 60_000);
    });
    const expectedEsNumber = new Intl.NumberFormat("es").format(1250);
    expect(esResult.current).toBe(`Actualizado hace ${expectedEsNumber} min`);

    const hiStart = new Date(Date.now() - 3 * 60_000);
    const { result: hiResult } = renderHook(() => useMinutesAgo(hiStart), {
      wrapper: makeWrapper("hi"),
    });
    const expectedHiNumber = new Intl.NumberFormat("hi").format(3);
    expect(hiResult.current).toBe(
      `${expectedHiNumber} मिनट पहले अपडेट किया गया`
    );
  });
});
