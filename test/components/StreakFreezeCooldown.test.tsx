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
import { calculateStreakFromDates } from "../../src/lib/streak";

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

function stubFetch(
  freeze: Record<string, unknown>,
  post?: Response,
  calendarOnly?: Set<string>
) {
  const metrics = calendarOnly
    ? calculateStreakFromDates(calendarOnly)
    : streak;
  const contributions = calendarOnly
    ? { days: 365, total: 0, data: {}, commits: [], complete: true }
    : { days: 365, total: 3, data: { "2026-11-01": 3 } };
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
          ? metrics
          : contributions;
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
    vi.useRealTimers();
  });

  it("lets a reviewer freeze a three-day streak with no commits", async () => {
    vi.setSystemTime(new Date("2026-11-04T12:00:00Z"));
    stubFetch(
      { hasFreeze: false, freezeDate: null, nextAvailable: null },
      Response.json({ freeze: { freeze_date: "2026-11-04" } }),
      new Set(["2026-11-01", "2026-11-02", "2026-11-03"])
    );
    renderTracker("en");
    const labels = enMessages.dashboard.streakTracker;
    expect(
      await screen.findByLabelText(labels.currentStreakTooltip)
    ).toHaveTextContent(/3\s*days/i);
    const button = await screen.findByTestId("streak-freeze-button");
    await waitFor(() => expect(button).toBeEnabled());
    fireEvent.click(button);
    fireEvent.click(await screen.findByText(labels.freezeModalConfirm));
    expect(fetch).toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/streak\/freeze\?/),
      expect.objectContaining({ method: "POST" })
    );
  });

  it("keeps the empty state when both activity sources are empty", async () => {
    stubFetch({ hasFreeze: false, nextAvailable: null }, undefined, new Set());
    renderTracker("en");
    expect(
      await screen.findByText(
        enMessages.dashboard.streakTracker.noContributionDataTitle
      )
    ).toBeInTheDocument();
    expect(screen.queryByTestId("streak-freeze-button")).toBeNull();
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
});
