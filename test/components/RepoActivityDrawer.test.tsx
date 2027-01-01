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
import RepoActivityDrawer from "@/components/RepoActivityDrawer";
import { AccountContext } from "@/components/AccountContext";
import { NextIntlClientProvider } from "next-intl";
import en from "../../messages/en.json";
import es from "../../messages/es.json";

const summarizeMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/coding-activity-insights", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coding-activity-insights")>()),
  summarizeCodingActivity: summarizeMock,
}));

function reply(status: number, body: unknown) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "content-type": "application/json" },
    })
  );
}

function formatLocalDateKey(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function IntlWrapper({
  children,
  locale = "en",
  messages = en,
}: {
  children: React.ReactNode;
  locale?: string;
  messages?: typeof en;
}) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages}>
      {children}
    </NextIntlClientProvider>
  );
}

function renderWithIntl(ui: React.ReactElement) {
  return render(ui, { wrapper: IntlWrapper });
}

function renderInSpanish(ui: React.ReactElement) {
  return render(ui, {
    wrapper: ({ children }) => (
      <IntlWrapper locale="es" messages={es}>
        {children}
      </IntlWrapper>
    ),
  });
}

function renderWithAccount(
  ui: React.ReactElement,
  selectedAccount: string | null = null
) {
  return render(
    <AccountContext.Provider
      value={{ selectedAccount, setSelectedAccount: vi.fn() }}
    >
      {ui}
    </AccountContext.Provider>,
    { wrapper: IntlWrapper }
  );
}

describe("RepoActivityDrawer", () => {
  let fetchMock: ReturnType<typeof vi.fn>;
  let onClose: ReturnType<typeof vi.fn<() => void>>;

  beforeEach(() => {
    localStorage.clear();
    document.body.style.overflow = "";
    onClose = vi.fn<() => void>();

    const todayKey = formatLocalDateKey(new Date());
    summarizeMock.mockReturnValue({
      totalActivities: 42,
      mostActiveDay: { day: "Wednesday", count: 15 },
      mostActiveHour: { label: "14:00 - 15:00", count: 9 },
    });

    fetchMock = vi.fn().mockImplementation(() =>
      reply(200, {
        timestamps: ["2026-11-30T14:15:00.000Z"],
        heatmapData: { [todayKey]: 5 },
      })
    );
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.clearAllMocks();
    document.body.style.overflow = "";
    localStorage.clear();
  });

  it("renders nothing and does not fetch when closed", () => {
    const { container } = renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/my-repo"
        isOpen={false}
        onClose={onClose}
      />
    );

    expect(container.firstChild).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.body.style.overflow).toBe("unset");
  });

  it("locks body scroll, shows loading skeleton, and renders summary and heatmap", async () => {
    let resolveFetch!: (res: Response) => void;
    fetchMock.mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve;
        })
    );

    const todayKey = formatLocalDateKey(new Date());

    renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/my-repo"
        isOpen={true}
        onClose={onClose}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveAttribute("aria-modal", "true");
    expect(screen.getByText("owner/my-repo")).toBeInTheDocument();
    expect(document.body.style.overflow).toBe("hidden");
    expect(dialog.querySelector(".dash-wait")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/metrics/repos/owner/my-repo/commits"
    );

    resolveFetch(
      new Response(
        JSON.stringify({
          timestamps: Array.from({ length: 5 }, () => new Date().toISOString()),
          heatmapData: { [todayKey]: 5 },
        }),
        { status: 200, headers: { "content-type": "application/json" } }
      )
    );

    await waitFor(() => {
      expect(screen.getByText("42")).toBeInTheDocument();
    });

    expect(screen.getByText("Total Commits (90d)")).toBeInTheDocument();
    expect(screen.getByText("Wednesday")).toBeInTheDocument();
    expect(screen.getByText("14:00 - 15:00")).toBeInTheDocument();
    expect(
      screen.getByText("Commit Heatmap (Last 90 Days)")
    ).toBeInTheDocument();
    expect(screen.getByTitle(`${todayKey}: 5 commits`)).toBeInTheDocument();
  });

  it("keeps loaded activity when only the close callback changes", async () => {
    const { rerender } = renderWithIntl(
      <RepoActivityDrawer repoName="owner/my-repo" isOpen onClose={onClose} />
    );
    await screen.findByText("42");

    const latestOnClose = vi.fn();
    rerender(
      <RepoActivityDrawer
        repoName="owner/my-repo"
        isOpen
        onClose={latestOnClose}
      />
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByText("42")).toBeInTheDocument();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(latestOnClose).toHaveBeenCalledOnce();
    expect(onClose).not.toHaveBeenCalled();
  });

  it("includes accountId query parameter when an account is selected", async () => {
    renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/my-repo"
        isOpen={true}
        onClose={onClose}
      />,
      "acc-99"
    );

    await waitFor(() => {
      expect(screen.getByText("42")).toBeInTheDocument();
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/metrics/repos/owner/my-repo/commits?accountId=acc-99"
    );
  });

  it("renders N/A fallbacks when mostActiveDay and mostActiveHour are missing", async () => {
    summarizeMock.mockReturnValue({
      totalActivities: 0,
      mostActiveDay: null,
      mostActiveHour: null,
    });

    renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/empty-repo"
        isOpen={true}
        onClose={onClose}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("0")).toBeInTheDocument();
    });

    expect(screen.getAllByText("N/A")).toHaveLength(2);
  });

  it("renders error fallback on API error payload or failed fetch", async () => {
    fetchMock.mockImplementationOnce(() =>
      reply(200, { error: "Repository not found" })
    );

    const { rerender } = renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/bad-repo"
        isOpen={true}
        onClose={onClose}
      />
    );

    await waitFor(() => {
      expect(
        screen.getByText("Failed to load repository activity.")
      ).toBeInTheDocument();
    });

    fetchMock.mockImplementationOnce(() => reply(500, {}));
    rerender(
      <AccountContext.Provider
        value={{ selectedAccount: null, setSelectedAccount: vi.fn() }}
      >
        <RepoActivityDrawer
          repoName="owner/other-repo"
          isOpen={true}
          onClose={onClose}
        />
      </AccountContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("Failed to load repository activity.")
      ).toBeInTheDocument();
    });
  });

  it("clears previous repo data when switching to a repo whose fetch fails", async () => {
    const { rerender } = renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/good-repo"
        isOpen={true}
        onClose={onClose}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("42")).toBeInTheDocument();
    });

    fetchMock.mockImplementationOnce(() => reply(500, {}));
    rerender(
      <AccountContext.Provider
        value={{ selectedAccount: null, setSelectedAccount: vi.fn() }}
      >
        <RepoActivityDrawer
          repoName="owner/failing-repo"
          isOpen={true}
          onClose={onClose}
        />
      </AccountContext.Provider>
    );

    await waitFor(() => {
      expect(
        screen.getByText("Failed to load repository activity.")
      ).toBeInTheDocument();
    });
    expect(screen.queryByText("42")).not.toBeInTheDocument();
  });

  it("URL-encodes selectedAccount in the commits request", async () => {
    renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/my-repo"
        isOpen={true}
        onClose={onClose}
      />,
      "org:my org"
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/metrics/repos/owner/my-repo/commits?accountId=org%3Amy%20org"
      );
    });
  });

  it("keeps keyboard focus in the drawer and restores it on Escape", async () => {
    function Harness() {
      const [open, setOpen] = React.useState(false);

      return (
        <>
          <button onClick={() => setOpen(true)}>
            Open repository activity
          </button>
          <button>Outside action</button>
          <RepoActivityDrawer
            repoName="owner/my-repo"
            isOpen={open}
            onClose={() => setOpen(false)}
          />
        </>
      );
    }

    renderWithAccount(<Harness />);
    const opener = screen.getByRole("button", {
      name: "Open repository activity",
    });
    opener.focus();
    fireEvent.click(opener);

    const close = screen.getByRole("button", { name: "Close drawer" });
    expect(close).toHaveFocus();
    expect(fireEvent.keyDown(close, { key: "Tab" })).toBe(false);
    expect(fireEvent.keyDown(close, { key: "Tab", shiftKey: true })).toBe(
      false
    );
    expect(close).toHaveFocus();

    await screen.findByText("42");
    fireEvent.keyDown(close, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it("calls onClose on close button, backdrop click, and Escape key, and restores overflow on unmount", async () => {
    const { container, unmount } = renderWithAccount(
      <RepoActivityDrawer
        repoName="owner/my-repo"
        isOpen={true}
        onClose={onClose}
      />
    );

    await waitFor(() => {
      expect(screen.getByText("42")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Close drawer" }));
    expect(onClose).toHaveBeenCalledTimes(1);

    const backdrop = container.querySelector('[aria-hidden="true"]');
    expect(backdrop).not.toBeNull();
    fireEvent.click(backdrop!);
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "Enter" });
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(3);

    unmount();
    expect(document.body.style.overflow).toBe("unset");
  });

  it("shows Spanish text and a localized weekday when the locale is Spanish", async () => {
    renderInSpanish(
      <AccountContext.Provider
        value={{ selectedAccount: null, setSelectedAccount: vi.fn() }}
      >
        <RepoActivityDrawer
          repoName="owner/my-repo"
          isOpen={true}
          onClose={onClose}
        />
      </AccountContext.Provider>
    );

    await waitFor(() => {
      expect(screen.getByText("42")).toBeInTheDocument();
    });
    expect(screen.getByText("Commits totales (90 d)")).toBeInTheDocument();
    expect(screen.getByText("miércoles")).toBeInTheDocument();
    expect(
      screen.getByText("Mapa de calor de commits (últimos 90 días)")
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Cerrar panel" })
    ).toBeInTheDocument();
  });

  it.each([
    ["Asia/Kolkata", "2026-11-30T23:30:00Z", "2026-11-30", "2026-12-01"],
    ["America/Los_Angeles", "2026-12-01T01:00:00Z", "2026-12-01", "2026-11-30"],
  ])(
    "places commits on their local day in %s",
    async (timeZone, timestamp, utcDay, localDay) => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-02T12:00:00Z"));
      const resolvedOptions = Intl.DateTimeFormat.prototype.resolvedOptions;
      const spy = vi
        .spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions")
        .mockImplementation(function (this: Intl.DateTimeFormat) {
          return { ...resolvedOptions.call(this), timeZone };
        });
      try {
        fetchMock.mockImplementation(() =>
          reply(200, { timestamps: [timestamp], heatmapData: { [utcDay]: 1 } })
        );
        renderWithAccount(
          <RepoActivityDrawer
            repoName="owner/my-repo"
            isOpen
            onClose={onClose}
          />
        );
        await screen.findByText("Total Commits (90d)");
        expect(screen.getByTitle(`${localDay}: 1 commit`)).toBeInTheDocument();
        expect(screen.getByTitle(`${utcDay}: 0 commits`)).toBeInTheDocument();
      } finally {
        spy.mockRestore();
        vi.useRealTimers();
      }
    }
  );
});
