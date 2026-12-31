import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";
import hiMessages from "../../messages/hi.json";
import ptBRMessages from "../../messages/pt-BR.json";
import StreakTracker from "../../src/components/StreakTracker";

vi.mock("@/components/AccountContext", () => ({
  useAccount: () => ({ selectedAccount: null }),
}));
vi.mock("@/components/dashboard/DashboardWidgetA11yContext", () => ({
  useDashboardWidgetA11y: () => ({
    setSummary: vi.fn(),
    setIsUpdating: vi.fn(),
  }),
}));
vi.mock("@/hooks/useCountUp", () => ({ useCountUp: (value: number) => value }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("html-to-image", () => ({ toPng: vi.fn() }));

const streak = {
  current: 3,
  longest: 3,
  lastCommitDate: "2026-11-01",
  totalActiveDays: 3,
  freezeDates: [],
};

function stubFetch(freeze: Record<string, unknown>, post?: Response) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: { method?: string }) => {
      if (
        url.startsWith("/api/streak/freeze") &&
        init?.method === "POST" &&
        post
      ) {
        return post;
      }
      const body = url.startsWith("/api/streak/freeze")
        ? freeze
        : url.includes("/api/metrics/streak")
          ? streak
          : { days: 365, total: 3, data: { "2026-11-01": 3 } };
      return new Response(JSON.stringify(body), { status: 200 });
    })
  );
}

const locales = {
  en: { messages: enMessages, note: "Next freeze available on Nov 8, 2026" },
  es: { messages: esMessages, note: "Próxima congelación disponible el" },
  hi: { messages: hiMessages, note: "अगला फ्रीज़" },
  "pt-BR": {
    messages: ptBRMessages,
    note: "Próximo congelamento disponível em",
  },
} as const;

function renderTracker(locale: keyof typeof locales) {
  return render(
    <NextIntlClientProvider locale={locale} messages={locales[locale].messages}>
      <StreakTracker />
    </NextIntlClientProvider>
  );
}

describe("StreakTracker freeze cooldown UI", () => {
  beforeEach(() => vi.clearAllMocks());
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("keeps the freeze button enabled when no cooldown is active", async () => {
    stubFetch({ hasFreeze: false, freezeDate: null, nextAvailable: null });
    renderTracker("en");
    const button = await screen.findByTestId("streak-freeze-button");
    await waitFor(() => expect(button).toBeEnabled());
    expect(screen.queryByTestId("streak-freeze-cooldown")).toBeNull();
    expect(screen.getByText("❄️ 1 available")).toBeInTheDocument();
  });

  it.each(Object.keys(locales) as Array<keyof typeof locales>)(
    "disables the button and explains the cooldown in %s",
    async (locale) => {
      stubFetch({
        hasFreeze: false,
        freezeDate: null,
        nextAvailable: "2026-11-08",
      });
      renderTracker(locale);
      const note = await screen.findByTestId("streak-freeze-cooldown");
      expect(note.textContent).toContain(locales[locale].note);
      expect(note.textContent).not.toContain("{date}");
      const button = screen.getByTestId("streak-freeze-button");
      expect(button).toBeDisabled();
      expect(button).toHaveAttribute(
        "aria-describedby",
        "streak-freeze-cooldown"
      );
      expect(screen.getByText(/❄️ 0/)).toBeInTheDocument();
    }
  );

  it("shows the localized reason when the server still rejects the freeze", async () => {
    stubFetch(
      { hasFreeze: false, freezeDate: null, nextAvailable: null },
      new Response(
        JSON.stringify({
          error: "Streak freezes are limited to one every 7 days.",
          code: "freeze_cooldown",
          next_available: "2026-11-08",
        }),
        { status: 409 }
      )
    );
    renderTracker("es");
    const button = await screen.findByTestId("streak-freeze-button");
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(
      await screen.findByText(
        esMessages.dashboard.streakTracker.freezeModalConfirm
      )
    );

    await waitFor(() => expect(toast.error).toHaveBeenCalledTimes(1));
    const message = vi.mocked(toast.error).mock.calls[0][0] as string;
    expect(message).toContain("una cada 7 días");
    expect(message).not.toContain("{date}");
    expect(message).not.toBe("Failed to activate streak freeze.");

    // The card now reflects the cooldown without another round trip.
    await waitFor(() =>
      expect(screen.getByTestId("streak-freeze-button")).toBeDisabled()
    );
    expect(screen.getByTestId("streak-freeze-cooldown")).toBeInTheDocument();
  });

  it("renders an accessible InfoTip for Streak Freeze", async () => {
    stubFetch({
      hasFreeze: false,
      usedThisWeek: false,
      nextAvailableDate: null,
    });
    renderTracker("en");

    const freezeTipBtn = await screen.findByRole("button", {
      name: "About Streak Freeze",
    });
    expect(freezeTipBtn).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(freezeTipBtn);
    expect(freezeTipBtn).toHaveAttribute("aria-expanded", "true");
  });
});
