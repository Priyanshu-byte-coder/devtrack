import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DailyNoteWidget from "@/components/DailyNoteWidget";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

function renderWithIntl(
  locale: "en" | "es" = "en",
  messages: typeof enMessages = enMessages
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      <DailyNoteWidget />
    </NextIntlClientProvider>
  );
}

describe("DailyNoteWidget", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            todayNote: "",
            yesterdayNote: "Review PRs",
          }),
          {
            status: 200,
            headers: { "Content-Type": "application/json" },
          }
        )
      )
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("themes the Today's plan textarea with CSS variables and no fixed grey classes", async () => {
    renderWithIntl();

    const textarea = await screen.findByRole("textbox", {
      name: "Today's coding plan",
    });

    expect(textarea.className).toContain("bg-[var(--control)]");
    expect(textarea.className).toContain("border-[var(--border)]");
    expect(textarea.className).toContain("text-[var(--foreground)]");
    expect(textarea.className).toContain(
      "placeholder:text-[var(--muted-foreground)]"
    );
    expect(textarea.className).toContain("focus:border-[var(--focus-ring)]");
    expect(textarea.className).toContain(
      "focus-visible:ring-[var(--focus-ring)]"
    );
    expect(textarea.className).not.toMatch(/\b(?:gray|slate|zinc|neutral)-/);
  });

  it("renders translated labels and placeholder in Spanish", async () => {
    renderWithIntl("es", esMessages);
    const textarea = await screen.findByRole("textbox", {
      name: "Plan de programación de hoy",
    });
    expect(textarea).toHaveAttribute("placeholder", "¿Qué vas a programar hoy?");
    expect(screen.getByRole("heading", { name: "Plan de hoy" })).toBeInTheDocument();
    expect(screen.getByText("Se guarda automáticamente")).toBeInTheDocument();
  });

  it("updates character count and toggles yesterday's plan", async () => {
    renderWithIntl();

    const textarea = await screen.findByRole("textbox", {
      name: "Today's coding plan",
    });

    fireEvent.change(textarea, { target: { value: "Ship Goals theme fix" } });
    expect(screen.getByText("20/280")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Yesterday you planned to:" })
    );
    await waitFor(() => {
      expect(screen.getByText("Review PRs")).toBeInTheDocument();
    });
  });
});
