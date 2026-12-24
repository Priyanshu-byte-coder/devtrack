import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import DailyNoteWidget from "@/components/DailyNoteWidget";
import messages from "../messages/en.json";

const previousDate = "2026-12-23";
const nextDate = "2026-12-24";
const previousPlan = "December 23 plan";
const nextPlan = "December 24 plan already saved";
const dateURL = (date: string) => `/api/daily-note?date=${date}`;

function mockResponse(url: string, init?: RequestInit) {
  if (init?.method === "POST" || init?.method === "DELETE")
    return Response.json({});
  if (url === dateURL(previousDate)) {
    return Response.json({ todayNote: previousPlan, yesterdayNote: "" });
  }
  if (url === dateURL(nextDate)) {
    return Response.json({ todayNote: nextPlan, yesterdayNote: previousPlan });
  }
  throw new Error(`Unexpected request: ${url}`);
}

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 23, 23, 59, 59, 750));
  fetchMock = vi.fn(async (url: string, init?: RequestInit) =>
    mockResponse(url, init)
  );
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function renderWidget() {
  await act(async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DailyNoteWidget />
      </NextIntlClientProvider>
    );
  });
  expect(screen.getByRole("textbox")).toHaveValue(previousPlan);
}
const advance = (ms: number) =>
  act(async () => vi.advanceTimersByTimeAsync(ms));

test("an open tab loads the new day's saved plan at local midnight", async () => {
  await renderWidget();
  await advance(250);
  expect(fetchMock.mock.calls).toEqual([
    [dateURL(previousDate)],
    [dateURL(nextDate)],
  ]);
  expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
  fireEvent.click(
    screen.getByRole("button", { name: "Yesterday you planned to:" })
  );
  expect(screen.getByText(previousPlan)).toBeInTheDocument();

  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Updated December 24 plan" },
  });
  await advance(500);
  expect(fetchMock).toHaveBeenLastCalledWith(
    "/api/daily-note",
    expect.objectContaining({
      method: "POST",
      body: JSON.stringify({
        note: "Updated December 24 plan",
        date: nextDate,
      }),
    })
  );
});

test.each(["focus", "visibilitychange"])(
  "catches a background tab's date change on %s",
  async (event) => {
    await renderWidget();
    // Simulate a sleeping device: the wall clock changes before the timer runs.
    vi.setSystemTime(new Date(2026, 11, 24, 8));
    await act(async () => {
      if (event === "focus") fireEvent.focus(window);
      else fireEvent(document, new Event("visibilitychange"));
    });
    expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
    expect(fetchMock).toHaveBeenLastCalledWith(dateURL(nextDate));
  }
);

test("flushes a pending prior-day edit to its captured date before loading the next plan", async () => {
  await renderWidget();
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Edited December 23 plan" },
  });
  // The debounce has not fired before midnight.
  await advance(250);
  expect(fetchMock.mock.calls).toEqual([
    [dateURL(previousDate)],
    [
      "/api/daily-note",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          note: "Edited December 23 plan",
          date: previousDate,
        }),
      }),
    ],
    [dateURL(nextDate)],
  ]);
  expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
  await advance(500);
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

test("waits for an in-flight prior-day save before switching days", async () => {
  vi.setSystemTime(new Date(2026, 11, 23, 23, 59, 59));
  let finishSave!: (response: Response) => void;
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    init?.method === "POST"
      ? new Promise<Response>((resolve) => {
          finishSave = resolve;
        })
      : Promise.resolve(mockResponse(url, init))
  );
  await renderWidget();
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Edited old plan" },
  });
  await advance(500);
  await advance(500);
  expect(fetchMock).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  await act(async () => finishSave(Response.json({})));
  expect(fetchMock).toHaveBeenLastCalledWith(dateURL(nextDate));
  expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
});

test("retains a failed prior-day write and retries it without overwriting the new plan", async () => {
  let first = true;
  fetchMock.mockImplementation(async (url: string, init?: RequestInit) => {
    if (init?.method === "POST" && first) {
      first = false;
      return Response.json({ error: "Failed save" }, { status: 500 });
    }
    return mockResponse(url, init);
  });
  await renderWidget();
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Edited old plan" },
  });
  await advance(250);
  expect(screen.getByRole("textbox")).toHaveValue("Edited old plan");
  expect(screen.getByRole("textbox")).toBeDisabled();
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Couldn't save your plan"
  );
  expect(fetchMock).not.toHaveBeenCalledWith(dateURL(nextDate));

  await act(async () =>
    fireEvent.click(screen.getByRole("button", { name: "Try again" }))
  );
  expect(fetchMock.mock.calls[2]).toEqual(fetchMock.mock.calls[1]);
  expect(fetchMock).toHaveBeenLastCalledWith(dateURL(nextDate));
  expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
  expect(screen.getByRole("textbox")).toBeEnabled();
});

test("a keystroke before the rollover timer runs cannot save yesterday's text to today", async () => {
  await renderWidget();
  vi.setSystemTime(new Date(2026, 11, 24, 8));
  fireEvent.change(screen.getByRole("textbox"), {
    target: { value: "Edited stale plan" },
  });
  await act(async () => {});
  expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
  expect(fetchMock.mock.calls).toEqual([
    [dateURL(previousDate)],
    [dateURL(nextDate)],
  ]);
});

test("a pending clear at midnight still deletes only the loaded day's note", async () => {
  await renderWidget();
  fireEvent.change(screen.getByRole("textbox"), { target: { value: "" } });
  await advance(250);
  expect(fetchMock.mock.calls).toEqual([
    [dateURL(previousDate)],
    [dateURL(previousDate), { method: "DELETE" }],
    [dateURL(nextDate)],
  ]);
  expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
});

test("does not display yesterday's data if the initial response spans midnight", async () => {
  let finishRead!: (response: Response) => void;
  fetchMock.mockImplementation((url: string, init?: RequestInit) =>
    url === dateURL(previousDate)
      ? new Promise<Response>((resolve) => {
          finishRead = resolve;
        })
      : Promise.resolve(mockResponse(url, init))
  );
  await act(async () => {
    render(
      <NextIntlClientProvider locale="en" messages={messages}>
        <DailyNoteWidget />
      </NextIntlClientProvider>
    );
  });
  await advance(250);
  await act(async () => finishRead(mockResponse(dateURL(previousDate))));
  expect(fetchMock.mock.calls).toEqual([
    [dateURL(previousDate)],
    [dateURL(nextDate)],
  ]);
  expect(screen.getByRole("textbox")).toHaveValue(nextPlan);
});
