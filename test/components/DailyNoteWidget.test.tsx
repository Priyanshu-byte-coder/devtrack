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
import DailyNoteWidget from "@/components/DailyNoteWidget";

const fetchMock = vi.fn();

function jsonResponse(body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { "Content-Type": "application/json" },
  });
}

const LOCAL_DATE = /^\/api\/daily-note\?date=\d{4}-\d{2}-\d{2}$/;

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("DailyNoteWidget", () => {
  it("themes the Today's plan textarea with CSS variables and no fixed grey classes", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ todayNote: "", yesterdayNote: "Review PRs" })
    );

    render(<DailyNoteWidget />);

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
    fetchMock.mockResolvedValue(
      jsonResponse({ todayNote: "", yesterdayNote: "Review PRs" })
    );

    render(<DailyNoteWidget />);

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

  it("loads the note for the browser's local date", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ todayNote: "Ship the fix", yesterdayNote: "Write tests" })
    );

    render(<DailyNoteWidget />);

    const textarea = await screen.findByLabelText("Today's coding plan");
    expect(textarea).toHaveValue("Ship the fix");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(expect.stringMatching(LOCAL_DATE));
  });

  it("does not save the freshly loaded note back to the server", async () => {
    fetchMock.mockResolvedValueOnce(
      jsonResponse({ todayNote: "Existing plan", yesterdayNote: "" })
    );

    render(<DailyNoteWidget />);
    await screen.findByLabelText("Today's coding plan");

    vi.useFakeTimers();
    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("saves edits against the local date after the debounce", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ todayNote: "", yesterdayNote: "" }))
      .mockResolvedValueOnce(jsonResponse({ id: "note-1" }));

    render(<DailyNoteWidget />);
    const textarea = await screen.findByLabelText("Today's coding plan");

    vi.useFakeTimers();
    fireEvent.change(textarea, {
      target: { value: "Finish the daily note fix" },
    });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toBe("/api/daily-note");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({
      note: "Finish the daily note fix",
      date: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/),
    });
  });

  it("clears the stored note when the textarea is emptied", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ todayNote: "Old plan", yesterdayNote: "" })
      )
      .mockResolvedValueOnce(jsonResponse({ success: true }));

    render(<DailyNoteWidget />);
    const textarea = await screen.findByLabelText("Today's coding plan");

    vi.useFakeTimers();
    fireEvent.change(textarea, { target: { value: "" } });
    await act(async () => {
      vi.advanceTimersByTime(500);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [url, init] = fetchMock.mock.calls[1] as [string, RequestInit];
    expect(url).toMatch(LOCAL_DATE);
    expect(init).toEqual({ method: "DELETE" });
  });
});
