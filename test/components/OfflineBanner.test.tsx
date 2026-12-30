import React from "react";
import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OfflineBanner from "@/components/OfflineBanner";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const register = vi.fn(() => Promise.resolve({}));
const postMessage = vi.fn();
const reload = vi.fn();

function show(locale = "en", messages: typeof en = en) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <OfflineBanner />
    </NextIntlClientProvider>
  );
}

describe("OfflineBanner", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("navigator", {
      onLine: true,
      serviceWorker: { register, controller: { postMessage } },
    });
    // Not in jsdom.
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        disconnect() {}
      }
    );
    vi.stubGlobal("location", { ...window.location, reload });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.clearAllMocks();
  });

  it("shows nothing while online", () => {
    show();
    expect(screen.queryByRole("status")).not.toBeInTheDocument();
  });

  it("announces that the page is offline, in the visitor's language", () => {
    show("es", es as unknown as typeof en);
    fireEvent(window, new Event("offline"));
    expect(screen.getByRole("status")).toHaveTextContent(es.common.offline);
  });

  it("shows up when the page opens without a connection", () => {
    Object.assign(navigator, { onLine: false });
    show();
    expect(screen.getByRole("status")).toHaveTextContent(en.common.offline);
  });

  it("goes away, refreshes the caches and reloads when back online", () => {
    show();
    fireEvent(window, new Event("offline"));
    fireEvent(window, new Event("online"));

    expect(screen.queryByRole("status")).not.toBeInTheDocument();
    expect(postMessage).toHaveBeenCalledWith({
      type: "DEVTRACK_REFRESH_CACHES",
    });
    expect(reload).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(750));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("registers the service worker in production only", () => {
    show().unmount();
    expect(register).not.toHaveBeenCalled();

    vi.stubEnv("NODE_ENV", "production");
    show();
    expect(register).toHaveBeenCalledWith("/sw.js", { scope: "/" });
  });
});
