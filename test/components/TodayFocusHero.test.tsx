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
import TodayFocusHero from "../../src/components/TodayFocusHero";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

const session = vi.hoisted(() => ({ githubId: "42" }));
vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: session, status: "authenticated" }),
}));

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function todayStorageKey() {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `devtrack_today_goal_42:${now.getFullYear()}-${month}-${day}`;
}

function renderWithIntl(
  ui: React.ReactElement,
  locale = "en",
  messages = enMessages
) {
  return render(
    <NextIntlClientProvider locale={locale} messages={messages}>
      {ui}
    </NextIntlClientProvider>
  );
}

describe("TodayFocusHero", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let consoleError: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    window.localStorage.clear();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    consoleError = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    window.localStorage.clear();
    consoleError.mockRestore();
    vi.unstubAllGlobals();
  });

  it("moves a goal saved without a user id to this user's key once", async () => {
    const legacy = todayStorageKey().replace("42:", "");
    window.localStorage.setItem(legacy, "Old local goal");
    fetchMock.mockReturnValue(reply(200, { goal: null }));
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByText("Old local goal")).toBeInTheDocument();
    expect(window.localStorage.getItem(legacy)).toBeNull();
    expect(window.localStorage.getItem(todayStorageKey())).toBe(
      "Old local goal"
    );
  });

  it("does not show another user's saved goal", async () => {
    window.localStorage.setItem(
      todayStorageKey().replace("42:", "7:"),
      "Someone else's goal"
    );
    fetchMock.mockReturnValue(reply(200, { goal: null }));
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByRole("textbox")).toHaveValue("");
  });

  it("shows an accessible prompt and placeholder in the empty form", async () => {
    fetchMock.mockReturnValue(reply(200, { goal: null }));
    renderWithIntl(<TodayFocusHero />);

    const input = await screen.findByRole("textbox");
    expect(input).toHaveAttribute("placeholder", "e.g. Fix the login bug…");
    expect(input).toHaveAccessibleName();
    const label = document.querySelector('label[for="today-focus-input"]');
    expect(label).toBeVisible();
    expect(label?.textContent).toBeTruthy();
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("keeps the form usable while the daily-focus request is pending", async () => {
    const request = deferred<Response>();
    fetchMock.mockReturnValue(request.promise);
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByRole("textbox")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/daily-focus\?date=\d{4}-\d{2}-\d{2}$/)
    );
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();

    request.resolve(await reply(200, {}));
  });

  it("remains usable and logs an error when the API request fails", async () => {
    fetchMock.mockRejectedValue(new Error("Network unavailable"));
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByRole("textbox")).toBeInTheDocument();
    await waitFor(() => {
      expect(consoleError).toHaveBeenCalledWith(
        "Failed to fetch daily focus",
        expect.any(Error)
      );
    });
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("shows the empty state when the API returns no goal", async () => {
    fetchMock.mockReturnValue(reply(200, {}));
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByRole("textbox")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
  });

  it("renders a saved goal returned by the API and caches it locally", async () => {
    fetchMock.mockReturnValue(
      reply(200, { goal: "Finish the accessibility tests" })
    );
    renderWithIntl(<TodayFocusHero />);

    expect(
      await screen.findByText("Finish the accessibility tests")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Done" })).toBeInTheDocument();
    expect(window.localStorage.getItem(todayStorageKey())).toBe(
      "Finish the accessibility tests"
    );
  });

  it("saves a new goal and sends it to the API", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { goal: null }))
      .mockReturnValueOnce(reply(200, { success: true }));
    renderWithIntl(<TodayFocusHero />);

    const input = await screen.findByRole("textbox");
    const saveButton = screen.getByRole("button", { name: "Save" });
    expect(saveButton).toBeDisabled();

    fireEvent.change(input, {
      target: { value: "  Ship issue #3776 tests  " },
    });
    expect(saveButton).toBeEnabled();
    fireEvent.click(saveButton);

    expect(
      await screen.findByText("Ship issue #3776 tests")
    ).toBeInTheDocument();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        "/api/daily-focus",
        expect.objectContaining({
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            goal_text: "Ship issue #3776 tests",
            date: todayStorageKey().replace("devtrack_today_goal_42:", ""),
          }),
        })
      );
    });
    expect(window.localStorage.getItem(todayStorageKey())).toBe(
      "Ship issue #3776 tests"
    );
  });

  it("does not replace a newly saved goal with a late load", async () => {
    const load = deferred<Response>();
    fetchMock
      .mockReturnValueOnce(load.promise)
      .mockReturnValueOnce(reply(200, { success: true }));
    renderWithIntl(<TodayFocusHero />);

    fireEvent.change(await screen.findByRole("textbox"), {
      target: { value: "Ship the new goal" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    await act(async () => {
      load.resolve(await reply(200, { goal: "Old server goal" }));
    });

    expect(screen.getByText("Ship the new goal")).toBeInTheDocument();
    expect(window.localStorage.getItem(todayStorageKey())).toBe(
      "Ship the new goal"
    );
  });

  it("does not restore a cleared goal when the initial load arrives late", async () => {
    window.localStorage.setItem(todayStorageKey(), "Old server goal");
    const load = deferred<Response>();
    fetchMock
      .mockReturnValueOnce(load.promise)
      .mockReturnValueOnce(reply(200, { success: true }));
    renderWithIntl(<TodayFocusHero />);

    fireEvent.click(await screen.findByRole("button", { name: "Done" }));

    await act(async () => {
      load.resolve(await reply(200, { goal: "Old server goal" }));
    });

    expect(screen.getByRole("textbox")).toHaveValue("");
    expect(window.localStorage.getItem(todayStorageKey())).toBeNull();
  });

  it("allows editing an existing goal", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { goal: "Existing goal" }))
      .mockReturnValueOnce(reply(200, { success: true }));
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByText("Existing goal")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Edit" }));

    expect(screen.getByRole("textbox")).toHaveValue("Existing goal");
  });

  it("clears the saved goal and returns to the empty form", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { goal: "To be cleared" }))
      .mockReturnValueOnce(reply(200, { success: true }));
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByText("To be cleared")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Done" }));

    expect(await screen.findByRole("textbox")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Save" })).toBeDisabled();
    await waitFor(() => {
      expect(fetchMock).toHaveBeenLastCalledWith(
        expect.stringMatching(/^\/api\/daily-focus\?date=\d{4}-\d{2}-\d{2}$/),
        { method: "DELETE" }
      );
    });
    expect(window.localStorage.getItem(todayStorageKey())).toBeNull();
  });

  it("keeps the old goal and the typed text when the server rejects a save", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { goal: "Old goal" }))
      .mockReturnValueOnce(
        reply(400, { error: "Goal must be 280 characters or fewer" })
      );
    renderWithIntl(<TodayFocusHero />);

    fireEvent.click(await screen.findByRole("button", { name: "Edit" }));
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "New goal" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save your focus. Try again."
    );
    // The form stays open with the text, so the user can fix it and retry,
    // and the next load doesn't silently swap the old goal back in.
    expect(screen.getByRole("textbox")).toHaveValue("New goal");
    expect(window.localStorage.getItem(todayStorageKey())).toBe("Old goal");
  });

  it("does not show a goal as saved when the save request cannot be sent", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { goal: null }))
      .mockRejectedValueOnce(new Error("Network unavailable"));
    renderWithIntl(<TodayFocusHero />);

    fireEvent.change(await screen.findByRole("textbox"), {
      target: { value: "Ship the fix" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't save your focus. Try again."
    );
    expect(screen.getByRole("textbox")).toHaveValue("Ship the fix");
    expect(window.localStorage.getItem(todayStorageKey())).toBeNull();
  });

  it("clears the error once a retried save succeeds", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { goal: null }))
      .mockReturnValueOnce(reply(500, { error: "Failed to save goal" }))
      .mockReturnValueOnce(reply(200, { success: true }));
    renderWithIntl(<TodayFocusHero />);

    fireEvent.change(await screen.findByRole("textbox"), {
      target: { value: "Ship the fix" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Ship the fix")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(window.localStorage.getItem(todayStorageKey())).toBe("Ship the fix");
  });

  it("keeps the goal when the server fails to clear it", async () => {
    fetchMock
      .mockReturnValueOnce(reply(200, { goal: "To be cleared" }))
      .mockReturnValueOnce(reply(500, { error: "Failed to clear goal" }));
    renderWithIntl(<TodayFocusHero />);

    fireEvent.click(await screen.findByRole("button", { name: "Done" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Couldn't clear your focus. Try again."
    );
    expect(screen.getByText("To be cleared")).toBeInTheDocument();
    expect(window.localStorage.getItem(todayStorageKey())).toBe(
      "To be cleared"
    );
  });

  it("limits the goal to the length the server accepts", async () => {
    fetchMock.mockReturnValue(reply(200, { goal: null }));
    renderWithIntl(<TodayFocusHero />);

    expect(await screen.findByRole("textbox")).toHaveAttribute(
      "maxLength",
      "280"
    );
  });

  it("shows Spanish text when the locale is Spanish", async () => {
    fetchMock.mockReturnValue(reply(200, { goal: null }));
    renderWithIntl(<TodayFocusHero />, "es", esMessages);

    const input = await screen.findByRole("textbox");
    expect(input).toHaveAttribute(
      "placeholder",
      "p. ej., corrige el error de inicio de sesión…"
    );
    expect(input).toHaveAccessibleName();
    const label = document.querySelector('label[for="today-focus-input"]');
    expect(label).toBeVisible();
    expect(label?.textContent).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Enfoque de hoy" })
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Guardar" })).toBeDisabled();
  });

  it("starts a new day's card when the dashboard is left open past midnight", async () => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    try {
      vi.setSystemTime(new Date(2026, 11, 12, 23, 59, 30));
      fetchMock.mockImplementation((url: string) =>
        reply(200, {
          goal: String(url).includes("date=2026-12-12")
            ? "yesterday's goal"
            : null,
        })
      );
      renderWithIntl(<TodayFocusHero />);
      await act(async () => {});
      expect(screen.getByText("yesterday's goal")).toBeInTheDocument();

      // Midnight passes while the tab stays open.
      await act(async () => {
        vi.advanceTimersByTime(60_000);
      });
      expect(screen.queryByText("yesterday's goal")).not.toBeInTheDocument();
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/daily-focus?date=2026-12-13"
      );

      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "ship the fix" },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Save" }));
      });

      const post = fetchMock.mock.calls.find(
        ([, init]) => init?.method === "POST"
      );
      expect(JSON.parse(post![1].body)).toEqual({
        goal_text: "ship the fix",
        date: "2026-12-13",
      });
      expect(
        window.localStorage.getItem("devtrack_today_goal_42:2026-12-13")
      ).toBe("ship the fix");
      expect(
        window.localStorage.getItem("devtrack_today_goal_42:2026-12-12")
      ).toBe("yesterday's goal");
    } finally {
      vi.useRealTimers();
    }
  });
});
