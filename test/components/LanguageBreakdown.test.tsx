import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider, createTranslator } from "next-intl";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import LanguageBreakdown from "@/components/LanguageBreakdown";
import en from "../../messages/en.json";
import es from "../../messages/es.json";
import { AccountContext } from "@/components/AccountContext";
import {
  DashboardWidgetA11yProvider,
  useDashboardWidgetA11yState,
} from "@/components/dashboard/DashboardWidgetA11yContext";

const enT = createTranslator({ locale: "en", messages: en });
const esT = createTranslator({ locale: "es", messages: es });

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

function A11yObserver() {
  const { summary, isUpdating } =
    useDashboardWidgetA11yState("language-breakdown");
  return (
    <div
      data-testid="a11y-state"
      data-summary={summary ?? ""}
      data-updating={String(isUpdating)}
    />
  );
}

function widgetTree(
  selectedAccount: string | null,
  locale = "en",
  messages: Record<string, unknown> = en
) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      <AccountContext.Provider
        value={{ selectedAccount, setSelectedAccount: vi.fn() }}
      >
        <DashboardWidgetA11yProvider>
          <LanguageBreakdown />
          <A11yObserver />
        </DashboardWidgetA11yProvider>
      </AccountContext.Provider>
    </NextIntlClientProvider>
  );
}

function renderWidget(
  selectedAccount: string | null = null,
  locale = "en",
  messages: Record<string, unknown> = en
) {
  const view = render(widgetTree(selectedAccount, locale, messages));
  return {
    ...view,
    switchAccount: (nextAccount: string | null) =>
      view.rerender(widgetTree(nextAccount, locale, messages)),
  };
}

describe("LanguageBreakdown", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn().mockImplementation(() => reply(200, { languages: [] }));
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("shows loading skeleton initially and updates a11y updating state", async () => {
    let resolveFetch!: (res: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    renderWidget();

    expect(
      screen.getByText(en.dashboard.languageBreakdown.title)
    ).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(
      screen.getByText(en.dashboard.languageBreakdown.loading)
    ).toBeInTheDocument();
    expect(screen.getByTestId("a11y-state")).toHaveAttribute(
      "data-updating",
      "true"
    );
    expect(fetchMock).toHaveBeenCalledWith("/api/metrics/languages");

    resolveFetch(
      new Response(
        JSON.stringify({
          languages: [{ name: "TypeScript", bytes: 5000, percentage: 100 }],
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    await waitFor(() => {
      expect(
        screen.getByText(enT("dashboard.languageBreakdown.count", { count: 1 }))
      ).toBeInTheDocument();
    });

    // The widget clears the updating flag in an effect after the data renders.
    await waitFor(() =>
      expect(screen.getByTestId("a11y-state")).toHaveAttribute(
        "data-updating",
        "false"
      )
    );
    await waitFor(() =>
      expect(screen.getByTestId("a11y-state")).toHaveAttribute(
        "data-summary",
        enT("dashboard.languageBreakdown.summary", {
          language: "TypeScript",
          percentage: "100",
          count: 1,
        })
      )
    );
  });

  it("encodes selectedAccount in the API request URL", async () => {
    fetchMock.mockImplementation(() =>
      reply(200, {
        languages: [{ name: "Go", bytes: 1000, percentage: 100 }],
      })
    );

    renderWidget("org/user+1");

    await waitFor(() => {
      expect(screen.getByText("Go")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/metrics/languages?accountId=org%2Fuser%2B1"
    );
  });

  it("ignores an older account response that finishes after the current one", async () => {
    const pending: Array<(response: Response) => void> = [];
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          pending.push(resolve);
        })
    );

    const view = renderWidget("account-one");
    await waitFor(() => expect(pending).toHaveLength(1));

    view.switchAccount("account-two");
    await waitFor(() => expect(pending).toHaveLength(2));

    pending[1](
      await reply(200, {
        languages: [{ name: "Rust", bytes: 1000, percentage: 100 }],
      })
    );
    expect(await screen.findByText("Rust")).toBeInTheDocument();

    pending[0](
      await reply(200, {
        languages: [{ name: "Go", bytes: 1000, percentage: 100 }],
      })
    );

    await waitFor(() => {
      expect(screen.getByText("Rust")).toBeInTheDocument();
      expect(screen.queryByText("Go")).not.toBeInTheDocument();
    });
  });

  it("keeps the current request loading when an older request fails", async () => {
    const pending: Array<{
      resolve: (response: Response) => void;
      reject: (reason?: unknown) => void;
    }> = [];
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve, reject) => {
          pending.push({ resolve, reject });
        })
    );

    const view = renderWidget("account-one");
    await waitFor(() => expect(pending).toHaveLength(1));

    view.switchAccount("account-two");
    await waitFor(() => expect(pending).toHaveLength(2));

    pending[0].reject(new Error("Old request failed"));

    expect(screen.getByRole("status")).toHaveAttribute("aria-busy", "true");
    expect(
      screen.queryByText(en.dashboard.languageBreakdown.error)
    ).not.toBeInTheDocument();

    pending[1].resolve(
      await reply(200, {
        languages: [{ name: "Rust", bytes: 1000, percentage: 100 }],
      })
    );

    expect(await screen.findByText("Rust")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("status")).not.toBeInTheDocument()
    );
  });

  it("renders empty state and clears a11y summary when no languages exist", async () => {
    fetchMock.mockImplementation(() => reply(200, { languages: [] }));

    renderWidget();

    await waitFor(() => {
      expect(
        screen.getByText(en.dashboard.languageBreakdown.emptyTitle)
      ).toBeInTheDocument();
    });

    expect(
      screen.getByText(en.dashboard.languageBreakdown.emptyBody)
    ).toBeInTheDocument();
    const createLink = screen.getByRole("link", {
      name: en.dashboard.languageBreakdown.createRepository,
    });
    expect(createLink).toHaveAttribute("href", "https://github.com/new");
    expect(screen.getByTestId("a11y-state")).toHaveAttribute(
      "data-summary",
      ""
    );
  });

  it("renders error message on non-OK response or network failure", async () => {
    fetchMock.mockImplementationOnce(() => reply(500, { error: "Boom" }));

    renderWidget();

    await waitFor(() => {
      expect(
        screen.getByText(en.dashboard.languageBreakdown.error)
      ).toBeInTheDocument();
    });
  });

  it("re-renders the error message in the new locale after a locale switch", async () => {
    fetchMock.mockImplementationOnce(() => reply(500, { error: "Boom" }));

    const view = renderWidget();

    await waitFor(() => {
      expect(
        screen.getByText(en.dashboard.languageBreakdown.error)
      ).toBeInTheDocument();
    });

    view.rerender(widgetTree(null, "es", es));

    expect(
      screen.getByText(es.dashboard.languageBreakdown.error)
    ).toBeInTheDocument();
    expect(
      screen.queryByText(en.dashboard.languageBreakdown.error)
    ).not.toBeInTheDocument();
  });

  it("renders chart segments, legend rows, and fallback color for unknown languages", async () => {
    fetchMock.mockImplementation(() =>
      reply(200, {
        languages: [
          { name: "TypeScript", bytes: 6000, percentage: 60 },
          { name: "Elixir", bytes: 4000, percentage: 40 },
        ],
      })
    );

    renderWidget();

    await waitFor(() => {
      expect(
        screen.getByText(enT("dashboard.languageBreakdown.count", { count: 2 }))
      ).toBeInTheDocument();
    });

    const chart = screen.getByRole("img");
    expect(chart).toHaveAttribute("aria-label", "TypeScript 60%, Elixir 40%");

    const tsSegment = screen.getByTitle("TypeScript 60%");
    const elixirSegment = screen.getByTitle("Elixir 40%");
    expect(tsSegment).toHaveStyle({ backgroundColor: "#3178c6", width: "60%" });
    expect(elixirSegment).toHaveStyle({
      backgroundColor: "#6b7280",
      width: "40%",
    });
    // The summary is published from an effect after the chart renders, so
    // on a busy CI runner it can lag the chart by a tick.
    await waitFor(() => {
      expect(screen.getByTestId("a11y-state")).toHaveAttribute(
        "data-summary",
        enT("dashboard.languageBreakdown.summary", {
          language: "TypeScript",
          percentage: "60",
          count: 2,
        })
      );
    });
  });

  it("collapses languages below 1% and beyond MAX_DISPLAY (6) into Others", async () => {
    fetchMock.mockImplementation(() =>
      reply(200, {
        languages: [
          { name: "TypeScript", bytes: 3000, percentage: 30 },
          { name: "Python", bytes: 2500, percentage: 25 },
          { name: "Go", bytes: 1500, percentage: 15 },
          { name: "Rust", bytes: 1000, percentage: 10 },
          { name: "Java", bytes: 1000, percentage: 10 },
          { name: "CSS", bytes: 500, percentage: 5 },
          { name: "HTML", bytes: 420, percentage: 4.2 }, // idx >= 6 -> Others
          { name: "Shell", bytes: 50, percentage: 0.5 }, // < 1% -> Others
        ],
      })
    );

    renderWidget();

    await waitFor(() => {
      expect(
        screen.getByText(enT("dashboard.languageBreakdown.count", { count: 8 }))
      ).toBeInTheDocument();
    });

    // Named: 30 + 25 + 15 + 10 + 10 + 5 = 95%; remainder 5% absorbed into Others
    expect(screen.getByText("Others")).toBeInTheDocument();
    expect(screen.getByTitle("Others 5%")).toBeInTheDocument();
    expect(screen.queryByText("HTML")).not.toBeInTheDocument();
    expect(screen.queryByText("Shell")).not.toBeInTheDocument();
  });
  it("explains how the shares are counted behind an (i)", async () => {
    fetchMock.mockImplementation(() =>
      reply(200, {
        languages: [
          { name: "Python", bytes: 22840, percentage: 98 },
          { name: "TypeScript", bytes: 4705089, percentage: 1.8 },
        ],
      })
    );
    renderWidget();

    const info = await screen.findByRole("button", {
      name: en.languageShares.infoLabel,
    });
    expect(info).toHaveAttribute("aria-expanded", "false");

    fireEvent.click(info);
    expect(info).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText(en.languageShares.body)).toBeInTheDocument();
    expect(screen.getByText(en.languageShares.scopeRecent)).toBeInTheDocument();
    // The heading keeps its own name.
    expect(
      screen.getByRole("heading", {
        name: en.dashboard.languageBreakdown.title,
      })
    ).toBeInTheDocument();
  });

  it("leaves the (i) out while loading and when there is nothing to explain", async () => {
    renderWidget();

    expect(
      screen.queryByRole("button", { name: en.languageShares.infoLabel })
    ).not.toBeInTheDocument();
    await screen.findByText(en.dashboard.languageBreakdown.emptyTitle);
    expect(
      screen.queryByRole("button", { name: en.languageShares.infoLabel })
    ).not.toBeInTheDocument();
  });

  it("renders Spanish copy from the catalogue", async () => {
    fetchMock.mockImplementation(() => reply(200, { languages: [] }));

    renderWidget(null, "es", es);

    expect(
      await screen.findByText(es.dashboard.languageBreakdown.emptyTitle)
    ).toBeInTheDocument();
    expect(
      screen.getByText(es.dashboard.languageBreakdown.emptyBody)
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", {
        name: es.dashboard.languageBreakdown.createRepository,
      })
    ).toBeInTheDocument();
  });

  it("renders the Spanish heading and count for loaded data", async () => {
    fetchMock.mockImplementation(() =>
      reply(200, {
        languages: [
          { name: "TypeScript", bytes: 6000, percentage: 60 },
          { name: "Elixir", bytes: 4000, percentage: 40 },
        ],
      })
    );

    renderWidget(null, "es", es);

    expect(
      screen.getByRole("heading", {
        name: es.dashboard.languageBreakdown.title,
      })
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.getByText(esT("dashboard.languageBreakdown.count", { count: 2 }))
      ).toBeInTheDocument();
    });
  });

  it("renders organization and combined language data selected via AccountToggle", async () => {
    fetchMock.mockImplementation(() =>
      reply(200, {
        languages: [{ name: "Rust", bytes: 2000, percentage: 100 }],
      })
    );

    const view = renderWidget("org:111:acme-org");
    await waitFor(() => expect(screen.getByText("Rust")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/metrics/languages?accountId=org%3A111%3Aacme-org"
    );

    view.unmount();
    renderWidget("combined");
    await waitFor(() => expect(screen.getByText("Rust")).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/metrics/languages?accountId=combined"
    );
  });
});
