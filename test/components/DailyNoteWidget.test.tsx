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

function localDateString(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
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

  it("fetches and saves notes with the user's local date, not the UTC date", async () => {
    const fetchMock = globalThis.fetch as unknown as ReturnType<typeof vi.fn>;

    renderWithIntl(<DailyNoteWidget />);

    await screen.findByRole("textbox", {
      name: "Today's coding plan",
    });

    // The initial load must ask for the browser's local date (#4715: the
    // UTC date would show yesterday's plan as today's east of UTC).
    expect(fetchMock).toHaveBeenCalledWith(
      `/api/daily-note?date=${localDateString()}`
    );

    fireEvent.change(
      screen.getByRole("textbox", { name: "Today's coding plan" }),
      { target: { value: "Ship the fix" } }
    );

    // The debounced auto-save fires 500ms after the last change.
    await new Promise((resolve) => setTimeout(resolve, 700));

    const postCalls = fetchMock.mock.calls.filter(
      (call) => (call[1] as RequestInit | undefined)?.method === "POST"
    );
    expect(postCalls.length).toBeGreaterThan(0);
    const lastPost = postCalls[postCalls.length - 1];
    expect(JSON.parse((lastPost[1] as RequestInit).body as string)).toEqual({
      note: "Ship the fix",
      date: localDateString(),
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
