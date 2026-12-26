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
import { NextIntlClientProvider, createTranslator } from "next-intl";
import GoalHistory from "@/components/GoalHistory";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";

const enT = createTranslator({ locale: "en", messages: enMessages });

function renderWithIntl(
  ui: React.ReactElement,
  locale = "en",
  messages: Record<string, unknown> = enMessages,
  timeZone = "UTC"
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={messages}
      timeZone={timeZone}
    >
      {ui}
    </NextIntlClientProvider>
  );
}

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

const mockHistory = [
  {
    id: "hist-1",
    goal_id: "goal-1",
    goal_title: "Daily Commits",
    goal_unit: "commits",
    period_start: "2026-11-02T00:00:00.000Z",
    period_end: "2026-11-08T23:59:59.999Z",
    target: 10,
    achieved: 12,
    completed: true,
  },
  {
    id: "hist-2",
    goal_id: "goal-2",
    goal_title: "PR Reviews",
    goal_unit: "reviews",
    period_start: "2026-10-26T00:00:00.000Z",
    period_end: "2026-11-01T23:59:59.999Z",
    target: 4,
    achieved: 2,
    completed: false,
  },
  {
    id: "hist-3",
    goal_id: "goal-3",
    goal_title: "Zero Target Edge",
    goal_unit: "tasks",
    period_start: "2026-10-19T00:00:00.000Z",
    period_end: "2026-10-25T23:59:59.999Z",
    target: 0,
    achieved: 3,
    completed: false,
  },
];

describe("GoalHistory", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => reply(200, { history: [] }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders collapsed by default and does not fetch until opened", () => {
    renderWithIntl(<GoalHistory />);

    const toggle = screen.getByRole("button", {
      name: enMessages.goals.history.toggle,
    });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(toggle).toHaveAttribute("aria-controls", "goal-history-panel");
    expect(document.getElementById("goal-history-panel")).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("shows loading skeleton when opened and fetches history only once", async () => {
    let resolveFetch!: (res: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    renderWithIntl(<GoalHistory />);

    const toggle = screen.getByRole("button", {
      name: enMessages.goals.history.toggle,
    });
    fireEvent.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByText(enMessages.goals.history.loading)
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/goals/history");

    resolveFetch(
      new Response(JSON.stringify({ history: mockHistory }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })
    );

    await waitFor(() => {
      expect(screen.getByText("Daily Commits")).toBeInTheDocument();
    });

    // Closing and reopening should not trigger another fetch
    fireEvent.click(toggle);
    expect(document.getElementById("goal-history-panel")).toBeNull();
    fireEvent.click(toggle);
    expect(screen.getByText("Daily Commits")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("renders empty state when history is empty", async () => {
    fetchMock.mockImplementation(() => reply(200, { history: [] }));

    renderWithIntl(<GoalHistory />);
    fireEvent.click(
      screen.getByRole("button", { name: enMessages.goals.history.toggle })
    );

    await waitFor(() => {
      expect(
        screen.getByText(enMessages.goals.history.empty)
      ).toBeInTheDocument();
    });
  });

  it("renders completed and missed entries with progress bars and formatted details", async () => {
    fetchMock.mockImplementation(() => reply(200, { history: mockHistory }));

    renderWithIntl(<GoalHistory />);
    fireEvent.click(
      screen.getByRole("button", { name: enMessages.goals.history.toggle })
    );

    const list = await screen.findByRole("list", {
      name: enMessages.goals.history.listAriaLabel,
    });
    const items = list.querySelectorAll("li");
    expect(items).toHaveLength(3);

    // Completed entry (12/10 capped at 100%)
    expect(screen.getByText("Daily Commits")).toBeInTheDocument();
    expect(
      screen.getAllByText(enMessages.goals.history.completed).length
    ).toBeGreaterThanOrEqual(1);
    expect(
      screen.getByText(`12/10 ${enT("goals.units.commits", { count: 10 })}`, {
        exact: false,
      })
    ).toBeInTheDocument();
    const completedBar = items[0].querySelector(".bg-success");
    expect(completedBar).toHaveStyle({ width: "100%" });

    // Missed entry (2/4 -> 50%)
    expect(screen.getByText("PR Reviews")).toBeInTheDocument();
    expect(
      screen.getByText(
        enT("goals.history.missedCount", { achieved: 2, target: 4 })
      )
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        // "reviews" is not a translatable unit, so it passes through verbatim.
        "2/4 reviews",
        { exact: false }
      )
    ).toBeInTheDocument();
    const missedBar = items[1].querySelector(".bg-accent\\/50");
    expect(missedBar).toHaveStyle({ width: "50%" });

    // Zero target edge case -> 0%
    expect(screen.getByText("Zero Target Edge")).toBeInTheDocument();
    expect(
      screen.getByText(
        enT("goals.history.missedCount", { achieved: 3, target: 0 })
      )
    ).toBeInTheDocument();
    const zeroBar = items[2].querySelector(".bg-accent\\/50");
    expect(zeroBar).toHaveStyle({ width: "0%" });
  });

  it.each([
    {
      locale: "en",
      messages: enMessages,
      weekly: "Nov 2, 2026",
      monthly: "Nov 1, 2026",
    },
    {
      locale: "es",
      messages: esMessages,
      weekly: "2 nov 2026",
      monthly: "1 nov 2026",
    },
  ])(
    "preserves archived UTC period dates in the $locale locale",
    async ({ locale, messages, weekly, monthly }) => {
      const monthlyHistory = {
        ...mockHistory[1],
        period_start: "2026-11-01T00:00:00.000Z",
        period_end: "2026-11-30T23:59:59.999Z",
      };
      fetchMock.mockImplementation(() =>
        reply(200, { history: [mockHistory[0], monthlyHistory] })
      );

      renderWithIntl(<GoalHistory />, locale, messages, "America/Los_Angeles");
      fireEvent.click(
        screen.getByRole("button", { name: messages.goals.history.toggle })
      );

      const list = await screen.findByRole("list", {
        name: messages.goals.history.listAriaLabel,
      });
      const items = list.querySelectorAll("li");
      const t = createTranslator({ locale, messages });
      expect
        .soft(items[0])
        .toHaveTextContent(t("goals.history.weekOf", { date: weekly }));
      expect
        .soft(items[1])
        .toHaveTextContent(t("goals.history.weekOf", { date: monthly }));
    }
  );

  it("displays API error message and retries successfully", async () => {
    fetchMock
      .mockImplementationOnce(() => reply(500, { error: "Database down" }))
      .mockImplementationOnce(() => reply(200, { history: [mockHistory[0]] }));

    renderWithIntl(<GoalHistory />);
    fireEvent.click(
      screen.getByRole("button", { name: enMessages.goals.history.toggle })
    );

    await waitFor(() => {
      expect(screen.getByText(/Database down/)).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: enMessages.goals.history.retry })
    );

    await waitFor(() => {
      expect(screen.getByText("Daily Commits")).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("displays fallback error on network failure and non-JSON error responses", async () => {
    fetchMock.mockRejectedValueOnce(new Error("Network failure"));

    renderWithIntl(<GoalHistory />);
    fireEvent.click(
      screen.getByRole("button", { name: enMessages.goals.history.toggle })
    );

    await waitFor(() => {
      expect(
        screen.getByText(enMessages.goals.history.loadNetwork, {
          exact: false,
        })
      ).toBeInTheDocument();
    });

    fetchMock.mockResolvedValueOnce(new Response("oops", { status: 502 }));
    fireEvent.click(
      screen.getByRole("button", { name: enMessages.goals.history.retry })
    );

    await waitFor(() => {
      expect(
        screen.getByText(enMessages.goals.history.loadFailed, {
          exact: false,
        })
      ).toBeInTheDocument();
    });
  });

  it("renders Spanish history labels and translated units when locale is es", async () => {
    fetchMock.mockImplementation(() =>
      reply(200, { history: [mockHistory[0]] })
    );

    renderWithIntl(<GoalHistory />, "es", esMessages);
    fireEvent.click(screen.getByRole("button", { name: /metas pasadas/i }));

    const list = await screen.findByRole("list", { name: "Metas pasadas" });
    expect(list).toBeInTheDocument();
    expect(screen.getByText("Completada")).toBeInTheDocument();
    expect(screen.getByText(/Semana del/)).toBeInTheDocument();
  });
});
