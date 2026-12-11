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
import DailyNoteWidget from "@/components/DailyNoteWidget";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

function renderWithIntl(
  ui: React.ReactElement,
  locale = "en",
  messages: Record<string, unknown> = enMessages
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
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
    renderWithIntl(<DailyNoteWidget />);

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

  it("updates character count and toggles yesterday's plan", async () => {
    renderWithIntl(<DailyNoteWidget />);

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

  it("renders Spanish translations when locale is es", async () => {
    renderWithIntl(<DailyNoteWidget />, "es", esMessages);

    expect(
      await screen.findByRole("textbox", {
        name: "Plan de programación de hoy",
      })
    ).toBeInTheDocument();
    expect(screen.getByText("Plan de hoy")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Ayer planeaste:" })
    ).toBeInTheDocument();
  });
});
