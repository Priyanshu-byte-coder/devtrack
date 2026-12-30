import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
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
    vi.useRealTimers();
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

  it("flushes a pending edit on unmount without a blur", async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn(async () =>
      Response.json({ todayNote: "Old plan" })
    );
    vi.stubGlobal("fetch", fetchMock);
    let view!: ReturnType<typeof render>;
    await act(async () => {
      view = renderWithIntl(<DailyNoteWidget />);
    });
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "New plan" },
    });
    await act(async () => view.unmount());
    await act(async () => vi.advanceTimersByTimeAsync(500));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock).toHaveBeenLastCalledWith(
      "/api/daily-note",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ note: "New plan", date: localDateString() }),
      })
    );
  });

  it.each(["untouched", "blur", "debounce"])(
    "only autosaves an actual edit, once (%s)",
    async (mode) => {
      vi.useFakeTimers();
      const fetchMock = vi.fn(async () =>
        Response.json({ todayNote: "Saved plan", yesterdayNote: "" })
      );
      vi.stubGlobal("fetch", fetchMock);
      await act(async () => {
        renderWithIntl(<DailyNoteWidget />);
      });

      const field = screen.getByRole("textbox");
      expect(field).toHaveValue("Saved plan");
      if (mode !== "untouched") {
        fireEvent.change(field, { target: { value: "Earlier edit" } });
        fireEvent.change(field, { target: { value: "Latest edit" } });
      }
      if (mode !== "debounce") fireEvent.blur(field);
      await act(async () => vi.advanceTimersByTimeAsync(1000));
      fireEvent.blur(field);
      await act(async () => vi.advanceTimersByTimeAsync(1000));

      expect(fetchMock).toHaveBeenCalledTimes(mode === "untouched" ? 1 : 2);
      if (mode !== "untouched") {
        expect(fetchMock).toHaveBeenLastCalledWith(
          "/api/daily-note",
          expect.objectContaining({
            method: "POST",
            body: JSON.stringify({
              note: "Latest edit",
              date: localDateString(),
            }),
          })
        );
      }
    }
  );

  it.each([
    ["", "blur"],
    ["   ", "debounce"],
  ])(
    "clears the saved local-date note once for %j via %s",
    async (value, trigger) => {
      vi.useFakeTimers();
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ todayNote: "Saved plan" }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", fetchMock);

      await act(async () => {
        renderWithIntl(<DailyNoteWidget />);
      });
      const field = screen.getByRole("textbox");
      fireEvent.change(field, { target: { value } });
      if (trigger === "blur") fireEvent.blur(field);
      await act(async () => vi.advanceTimersByTimeAsync(500));
      fireEvent.blur(field);
      await act(async () => vi.advanceTimersByTimeAsync(500));

      expect(fetchMock).toHaveBeenCalledTimes(2);
      expect(fetchMock).toHaveBeenLastCalledWith(
        `/api/daily-note?date=${localDateString()}`,
        { method: "DELETE" }
      );
    }
  );

  it.each([
    ["Edited plan", "", "POST", "DELETE"],
    ["", "Edited plan", "DELETE", "POST"],
  ])(
    "keeps an in-flight edit and the next edit in order (%s → %s)",
    async (firstValue, secondValue, firstMethod, secondMethod) => {
      vi.useFakeTimers();
      let finishFirst!: (response: Response) => void;
      const firstWrite = new Promise<Response>((resolve) => {
        finishFirst = resolve;
      });
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce(Response.json({ todayNote: "Saved plan" }))
        .mockReturnValueOnce(firstWrite)
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      vi.stubGlobal("fetch", fetchMock);

      await act(async () => {
        renderWithIntl(<DailyNoteWidget />);
      });
      const field = screen.getByRole("textbox");
      fireEvent.change(field, { target: { value: firstValue } });
      await act(async () => vi.advanceTimersByTimeAsync(500));
      expect(fetchMock.mock.calls[1]?.[1]?.method).toBe(firstMethod);

      fireEvent.change(field, { target: { value: secondValue } });
      await act(async () => vi.advanceTimersByTimeAsync(500));
      expect(fetchMock).toHaveBeenCalledTimes(2);

      await act(async () => {
        finishFirst(new Response(null, { status: 204 }));
      });
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[2]?.[1]?.method).toBe(secondMethod);
    }
  );

  it("retries a failed save on a later blur without duplicating successful writes", async () => {
    vi.useFakeTimers();
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ todayNote: "Saved plan" }))
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      await act(async () => {
        renderWithIntl(<DailyNoteWidget />);
      });

      const field = screen.getByRole("textbox");
      fireEvent.change(field, { target: { value: "New plan" } });
      await act(async () => vi.advanceTimersByTimeAsync(500));
      expect(error).toHaveBeenCalledWith("Failed to save note");
      await act(async () => {
        fireEvent.blur(field);
      });
      fireEvent.blur(field);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(fetchMock.mock.calls[1]).toEqual(fetchMock.mock.calls[2]);
    } finally {
      error.mockRestore();
    }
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
