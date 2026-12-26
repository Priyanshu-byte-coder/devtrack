import React from "react";
import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import BoardWelcome from "@/components/dashboard/BoardWelcome";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

const toastMocks = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastMocks }));

function renderWithIntl(locale = "en", messages: Record<string, unknown> = enMessages) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <BoardWelcome
        publicSince={new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()}
        onHidden={vi.fn()}
      />
    </NextIntlClientProvider>
  );
}

describe("BoardWelcome", () => {
  beforeEach(() => {
    localStorage.clear();
    toastMocks.success.mockReset();
    toastMocks.error.mockReset();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 200 })));
  });

  afterEach(() => vi.unstubAllGlobals());

  it("renders the welcome banner in English and can dismiss it", async () => {
    renderWithIntl();
    expect(await screen.findByRole("region", { name: "You're on the leaderboard" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("region")).not.toBeInTheDocument());
  });

  it("renders translated labels and accessible names in Spanish", async () => {
    renderWithIntl("es", esMessages);
    expect(await screen.findByRole("region", { name: "Estás en la clasificación" })).toBeInTheDocument();
    expect(screen.getByText("Nuevo desafío")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver la clasificación" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ocultarme" })).toBeInTheDocument();
  });

  it("uses translated feedback when hiding the profile", async () => {
    renderWithIntl("es", esMessages);
    fireEvent.click(await screen.findByRole("button", { name: "Ocultarme" }));
    await waitFor(() => expect(toastMocks.success).toHaveBeenCalledWith(
      "Tu perfil está oculto. Puedes volver desde Configuración."
    ));
  });
});
