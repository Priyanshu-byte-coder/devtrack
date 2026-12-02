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

const summarizeMock = vi.hoisted(() => vi.fn());

vi.mock("@/lib/coding-activity-insights", () => ({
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

function renderWithAccount(
  ui: React.ReactElement,
  selectedAccount: string | null = null
) {
  return render(
    <AccountContext.Provider
      value={{ selectedAccount, setSelectedAccount: vi.fn() }}
    >
      {ui}
    </AccountContext.Provider>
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
    expect(dialog.querySelector(".animate-pulse")).not.toBeNull();
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/metrics/repos/owner/my-repo/commits"
    );

    resolveFetch(
      new Response(
        JSON.stringify({
          timestamps: ["2026-11-30T14:15:00.000Z"],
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
});
