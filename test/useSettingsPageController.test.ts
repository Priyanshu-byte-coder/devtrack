import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";

const mockPush = vi.fn();
const mockReplace = vi.fn();
let mockStatus: "authenticated" | "unauthenticated" | "loading" =
  "authenticated";

vi.mock("next-auth/react", () => ({
  useSession: () => ({
    data: mockStatus === "authenticated" ? { githubLogin: "octocat" } : null,
    status: mockStatus,
  }),
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: mockPush, replace: mockReplace }),
}));

vi.mock("next-intl", () => ({
  useLocale: () => "en",
  useTranslations: () => (key: string) => key,
}));

vi.mock("@/hooks/useHeatmapTheme", () => ({
  useHeatmapTheme: () => ({ theme: "default", setTheme: vi.fn() }),
}));

vi.mock("@/hooks/useCopyToClipboard", () => ({
  useCopyToClipboard: () => ({ copy: vi.fn(), isCopied: false }),
}));

import { useSettingsPageController } from "../src/hooks/useSettingsPageController";

describe("useSettingsPageController navigation guard", () => {
  beforeEach(() => {
    mockStatus = "authenticated";
    mockPush.mockClear();
    mockReplace.mockClear();
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({}),
      })
    );
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("calls router.replace('/') when unauthenticated", () => {
    mockStatus = "unauthenticated";
    renderHook(() => useSettingsPageController());

    expect(mockReplace).toHaveBeenCalledWith("/");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("returns to the previous history entry when confirming Leave after Back", async () => {
    window.history.pushState({}, "", "/home");
    window.history.pushState({}, "", "/dashboard");
    window.history.pushState({}, "", "/dashboard/settings");

    const { result } = renderHook(() => useSettingsPageController());

    act(() => {
      result.current.setIsDirty(true);
    });

    act(() => {
      window.history.back();
    });

    await waitFor(() => {
      expect(result.current.showConfirmModal).toBe(true);
    });
    expect(window.location.pathname).toBe("/dashboard/settings");

    act(() => {
      result.current.handleConfirmLeave();
    });

    await waitFor(() => {
      expect(window.location.pathname).toBe("/dashboard");
    });
    expect(result.current.showConfirmModal).toBe(false);
  });

  it("stays on Settings when cancelling Leave after Back", async () => {
    window.history.pushState({}, "", "/home");
    window.history.pushState({}, "", "/dashboard");
    window.history.pushState({}, "", "/dashboard/settings");

    const { result } = renderHook(() => useSettingsPageController());

    act(() => {
      result.current.setIsDirty(true);
    });

    act(() => {
      window.history.back();
    });

    await waitFor(() => {
      expect(result.current.showConfirmModal).toBe(true);
    });

    act(() => {
      result.current.handleCancelLeave();
    });

    expect(result.current.showConfirmModal).toBe(false);
    expect(window.location.pathname).toBe("/dashboard/settings");
  });

  it("does not intercept mailto, tel, target=_blank, or modifier clicks", () => {
    const { result } = renderHook(() => useSettingsPageController());

    act(() => {
      result.current.setIsDirty(true);
    });

    const cases: Array<{
      href: string;
      target?: string;
      clickInit?: MouseEventInit;
    }> = [
      { href: "mailto:test@example.com" },
      { href: "tel:+1234567890" },
      { href: "/dashboard", target: "_blank" },
      { href: "/dashboard", clickInit: { metaKey: true } },
      { href: "/dashboard", clickInit: { ctrlKey: true } },
      { href: "/dashboard", clickInit: { button: 1 } },
    ];

    for (const testCase of cases) {
      const link = document.createElement("a");
      link.setAttribute("href", testCase.href);
      if (testCase.target) link.target = testCase.target;
      document.body.appendChild(link);

      act(() => {
        link.dispatchEvent(
          new MouseEvent("click", {
            bubbles: true,
            cancelable: true,
            ...testCase.clickInit,
          })
        );
      });

      expect(result.current.showConfirmModal).toBe(false);
      document.body.removeChild(link);
    }
  });

  it("intercepts normal internal link clicks when dirty", () => {
    const { result } = renderHook(() => useSettingsPageController());

    act(() => {
      result.current.setIsDirty(true);
    });

    const link = document.createElement("a");
    link.setAttribute("href", "/dashboard");
    document.body.appendChild(link);

    const event = new MouseEvent("click", {
      bubbles: true,
      cancelable: true,
      button: 0,
    });

    act(() => {
      link.dispatchEvent(event);
    });

    expect(event.defaultPrevented).toBe(true);
    expect(result.current.showConfirmModal).toBe(true);

    document.body.removeChild(link);
  });
});
