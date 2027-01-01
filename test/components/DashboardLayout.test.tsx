import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
  signOut: vi.fn(),
  push: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("next-auth/react", () => ({
  useSession: mocks.useSession,
  signOut: mocks.signOut,
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mocks.push }),
}));

vi.mock("sonner", () => ({
  toast: { error: mocks.toastError },
}));

vi.mock("@/components/shell/AppShell", () => ({
  default: ({ children }: { children: React.ReactNode }) => (
    <div data-testid="app-shell">{children}</div>
  ),
}));

import DashboardLayout from "@/app/dashboard/DashboardLayoutClient";

function renderLayout(
  locale: "en" | "es" = "en",
  messages: Record<string, unknown> = enMessages
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <DashboardLayout loading={<p>Loading your HQ</p>}>
        <div data-testid="dashboard-child">Child Content</div>
      </DashboardLayout>
    </NextIntlClientProvider>
  );
}

/** Sign in, then back to the page set up in beforeEach. */
const SIGN_IN_AGAIN =
  "/auth/signin?callbackUrl=%2Fdashboard%2Fsettings%3Ftab%3Demail%23digest";

describe("DashboardLayout banners and toasts", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.clearAllMocks();
    window.history.replaceState(
      null,
      "",
      "/dashboard/settings?tab=email#digest"
    );
    mocks.useSession.mockReturnValue({
      data: { user: { name: "Octocat" } },
      status: "authenticated",
    });
    mocks.signOut.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    window.history.replaceState(null, "", "/");
    globalThis.fetch = originalFetch;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the loading screen, not a blank one, until the session is known", () => {
    mocks.useSession.mockReturnValue({ data: null, status: "loading" });
    renderLayout();
    expect(screen.getByText("Loading your HQ")).toBeInTheDocument();
    expect(screen.queryByTestId("dashboard-child")).not.toBeInTheDocument();
  });

  it("displays translated TokenRevokedBanner text and button label, and signs out on click", async () => {
    mocks.useSession.mockReturnValue({
      data: { error: "TokenRevoked" },
      status: "authenticated",
    });

    const { unmount } = renderLayout("en", enMessages);

    expect(
      screen.getByText(enMessages.dashboard.layoutBanners.tokenRevokedMessage)
    ).toBeInTheDocument();
    const button = screen.getByRole("button", {
      name: enMessages.dashboard.layoutBanners.reauthenticate,
    });
    expect(button).toBeInTheDocument();

    fireEvent.click(button);
    await waitFor(() => {
      expect(mocks.signOut).toHaveBeenCalledWith({ redirect: false });
      expect(mocks.push).toHaveBeenCalledWith(SIGN_IN_AGAIN);
    });

    unmount();

    renderLayout("es", esMessages);
    expect(
      screen.getByText(esMessages.dashboard.layoutBanners.tokenRevokedMessage)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: esMessages.dashboard.layoutBanners.reauthenticate,
      })
    ).toBeInTheDocument();
  });

  it("displays translated rate-limit toast with interpolated resetAt timestamp on 429", async () => {
    const resetAtIso = "2026-12-01T14:30:00Z";
    const expectedFormattedReset = new Date(resetAtIso).toLocaleString(
      undefined,
      {
        day: "numeric",
        month: "short",
        hour: "numeric",
        minute: "2-digit",
      }
    );

    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: "GITHUB_RATE_LIMITED",
          rateLimit: { resetAt: resetAtIso },
        }),
        { status: 429, headers: { "Content-Type": "application/json" } }
      )
    );
    vi.stubGlobal("fetch", fetchMock);

    renderLayout("en", enMessages);
    const res = await window.fetch("/api/metrics/activity");
    expect(res.status).toBe(429);

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        enMessages.dashboard.layoutBanners.rateLimitTitle,
        {
          description: `Data will refresh at ${expectedFormattedReset}.`,
        }
      );
    });
  });

  it("displays translated fallback rate-limit description when resetAt is absent", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ error: "GITHUB_RATE_LIMITED" }), {
        status: 429,
        headers: { "Content-Type": "application/json" },
      })
    );
    vi.stubGlobal("fetch", fetchMock);

    renderLayout("en", enMessages);
    await window.fetch("/api/metrics/prs");

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        enMessages.dashboard.layoutBanners.rateLimitTitle,
        {
          description:
            enMessages.dashboard.layoutBanners.rateLimitRetryDescription,
        }
      );
    });
  });

  it("shows translated session-expired toast and redirects on confirmed 401 session expiry", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/session") {
        return new Response(JSON.stringify({}), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderLayout("en", enMessages);
    const res = await window.fetch("/api/goals");
    expect(res.status).toBe(401);

    await waitFor(() => {
      expect(mocks.toastError).toHaveBeenCalledWith(
        enMessages.dashboard.layoutBanners.sessionExpired
      );
      expect(mocks.signOut).toHaveBeenCalledWith({ redirect: false });
      expect(mocks.push).toHaveBeenCalledWith(SIGN_IN_AGAIN);
    });
  });

  describe("when several requests find the session expired", () => {
    beforeEach(() => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (input: RequestInfo | URL) =>
          String(input) === "/api/auth/session"
            ? Response.json({})
            : Response.json({ error: "Unauthorized" }, { status: 401 })
        )
      );
      mocks.push.mockImplementation((href: string) =>
        window.history.replaceState(null, "", href)
      );
    });

    afterEach(() => {
      mocks.push.mockReset();
      mocks.signOut.mockReset();
    });

    it("signs out once and keeps the page that was open", async () => {
      // The second sign-out would end after the first one has navigated.
      mocks.signOut
        .mockResolvedValueOnce(undefined)
        .mockImplementationOnce(
          () => new Promise((resolve) => setTimeout(resolve, 20))
        );

      renderLayout();
      const responses = await Promise.all([
        window.fetch("/api/goals"),
        window.fetch("/api/streak"),
      ]);

      expect(responses.map((res) => res.status)).toEqual([401, 401]);
      expect(mocks.push.mock.calls).toEqual([[SIGN_IN_AGAIN]]);
      expect(mocks.signOut).toHaveBeenCalledTimes(1);
      expect(mocks.toastError).toHaveBeenCalledTimes(1);
    });

    it("returns to the page open when the 401 came, not a later one", async () => {
      mocks.signOut.mockImplementationOnce(async () => {
        window.history.replaceState(null, "", "/auth/signin");
      });
      renderLayout();
      await window.fetch("/api/goals");
      expect(mocks.push.mock.calls).toEqual([[SIGN_IN_AGAIN]]);
    });

    it("tries again on the next 401 if signing out failed", async () => {
      mocks.signOut.mockRejectedValueOnce(new Error("offline"));
      renderLayout();
      await expect(window.fetch("/api/goals")).rejects.toThrow("offline");
      await window.fetch("/api/goals");
      expect(mocks.push.mock.calls).toEqual([[SIGN_IN_AGAIN]]);
    });
  });

  it("does not sign out when session verification fails transiently after a 401", async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url === "/api/auth/session") {
        return new Response("Internal Server Error", { status: 500 });
      }
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });
    });
    vi.stubGlobal("fetch", fetchMock);

    renderLayout("en", enMessages);
    const res = await window.fetch("/api/goals");
    expect(res.status).toBe(401);

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/auth/session", {
        cache: "no-store",
      });
    });
    expect(mocks.toastError).not.toHaveBeenCalled();
    expect(mocks.signOut).not.toHaveBeenCalled();
    expect(mocks.push).not.toHaveBeenCalled();
  });

  it("restores original window.fetch on unmount", () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const { unmount } = renderLayout("en", enMessages);
    expect(window.fetch).not.toBe(fetchMock);

    unmount();
    expect(window.fetch).toBe(fetchMock);
  });
});
