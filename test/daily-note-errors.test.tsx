import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import DailyNoteWidget from "@/components/DailyNoteWidget";
import enMessages from "../messages/en.json";

const LOAD_ERROR = "Couldn't load your plan. Try again.";
const SAVE_ERROR = "Couldn't save your plan. Try again.";

const serverError = () =>
  Response.json({ error: "Failed to fetch daily notes" }, { status: 500 });

async function renderWidget() {
  await act(async () => {
    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <DailyNoteWidget />
      </NextIntlClientProvider>
    );
  });
}

/** Types into the note and lets the 500ms autosave run. */
async function typeAndAutosave(value: string) {
  fireEvent.change(screen.getByRole("textbox"), { target: { value } });
  await act(async () => vi.advanceTimersByTimeAsync(500));
}

describe("DailyNoteWidget when a request fails", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    vi.useFakeTimers();
    fetchMock.mockReset();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it.each([
    ["a 500", () => Promise.resolve(serverError())],
    ["a network error", () => Promise.reject(new TypeError("Failed to fetch"))],
  ])(
    "doesn't offer an empty note to type over after %s on load",
    async (_name, respond) => {
      fetchMock.mockImplementationOnce(respond);
      await renderWidget();

      expect(screen.getByRole("alert")).toHaveTextContent(LOAD_ERROR);
      // Anything typed here would replace the note that failed to load.
      expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    }
  );

  it("loads the saved note when the user tries again", async () => {
    fetchMock
      .mockResolvedValueOnce(serverError())
      .mockResolvedValueOnce(Response.json({ todayNote: "Saved plan" }));
    await renderWidget();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });

    expect(screen.getByRole("textbox")).toHaveValue("Saved plan");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["saving", "New plan"],
    ["clearing", ""],
  ])("says so when %s the note fails", async (_name, value) => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ todayNote: "Saved plan" }))
      .mockResolvedValueOnce(serverError());
    await renderWidget();
    await typeAndAutosave(value);

    expect(screen.getByRole("alert")).toHaveTextContent(SAVE_ERROR);
    // The typed text stays, so nothing is lost.
    expect(screen.getByRole("textbox")).toHaveValue(value);
  });

  it("retries a failed save from the button and drops the error", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ todayNote: "Saved plan" }))
      .mockResolvedValueOnce(serverError())
      .mockResolvedValueOnce(Response.json({}));
    await renderWidget();
    await typeAndAutosave("New plan");

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(fetchMock.mock.calls[2]).toEqual(fetchMock.mock.calls[1]);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("drops the error once a later edit is saved", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ todayNote: "" }))
      .mockResolvedValueOnce(serverError())
      .mockResolvedValueOnce(Response.json({}));
    await renderWidget();
    await typeAndAutosave("First try");
    expect(screen.getByRole("alert")).toBeInTheDocument();

    await typeAndAutosave("Second try");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("shows no error when loading and saving work", async () => {
    fetchMock
      .mockResolvedValueOnce(Response.json({ todayNote: "Saved plan" }))
      .mockResolvedValueOnce(Response.json({}));
    await renderWidget();
    await typeAndAutosave("New plan");

    expect(screen.getByRole("textbox")).toHaveValue("New plan");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });
});
