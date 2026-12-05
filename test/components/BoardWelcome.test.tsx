import React from "react";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BoardWelcome from "@/components/dashboard/BoardWelcome";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

const toastMocks = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast: {
    success: toastMocks.success,
    error: toastMocks.error,
  },
}));

function renderWithIntl(
  ui: React.ReactElement,
  locale: "en" | "es" = "en",
  messages: typeof enMessages = enMessages
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
    </NextIntlClientProvider>
  );
}

function recentPublicSince() {
  return new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
}

describe("BoardWelcome", () => {
  beforeEach(() => {
    localStorage.clear();
    toastMocks.success.mockReset();
    toastMocks.error.mockReset();
    vi.stubGlobal("fetch", vi.fn());
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the banner and supports dismissing it", async () => {
    renderWithIntl(
      <BoardWelcome publicSince={recentPublicSince()} onHidden={vi.fn()} />
    );

    expect(await screen.findByRole("region", { name: "You're on the leaderboard" })).toBeInTheDocument();
    expect(screen.getByText("New challenger")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));

    await waitFor(() => {
      expect(screen.queryByRole("region", { name: "You're on the leaderboard" })).not.toBeInTheDocument();
    });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("renders translated copy in Spanish", async () => {
    renderWithIntl(
      <BoardWelcome publicSince={recentPublicSince()} onHidden={vi.fn()} />,
      "es",
      esMessages
    );

    expect(await screen.findByRole("region", { name: "Estás en la clasificación" })).toBeInTheDocument();
    expect(screen.getByText("Nuevo desafío")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver la clasificación" })).toBeInTheDocument();
  });

  it("hides the profile and shows success when the request succeeds", async () => {
    const onHidden = vi.fn();
    const fetchMock = vi.mocked(fetch);
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 200 }));

    renderWithIntl(
      <BoardWelcome publicSince={recentPublicSince()} onHidden={onHidden} />
    );

    fireEvent.click(await screen.findByRole("button", { name: "Hide me" }));

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/user/settings",
        expect.objectContaining({
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ is_public: false, leaderboard_opt_in: false }),
        })
      );
      expect(onHidden).toHaveBeenCalledTimes(1);
      expect(toastMocks.success).toHaveBeenCalledWith(
        "You're hidden. Rejoin any time in Settings."
      );
    });
  });
});
