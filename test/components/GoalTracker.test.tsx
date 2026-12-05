import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DashboardWidgetA11yProvider } from "@/components/dashboard/DashboardWidgetA11yContext";

const mocks = vi.hoisted(() => ({
  useSession: vi.fn(),
}));

vi.mock("next-auth/react", () => ({
  useSession: mocks.useSession,
}));

import GoalTracker from "@/components/GoalTracker";

function renderGoalTracker() {
  return render(
    <DashboardWidgetA11yProvider>
      <GoalTracker />
    </DashboardWidgetA11yProvider>
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("GoalTracker component — loading error and empty state", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.useSession.mockReturnValue({
      data: { githubLogin: "octocat" },
      status: "authenticated",
    });

    Object.defineProperty(window, "matchMedia", {
      writable: true,
      configurable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the loading error without the empty-state hint when initial /api/goals fails", async () => {
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      if (String(input) === "/api/goals") {
        return Promise.resolve(
          jsonResponse({ error: "Internal Server Error" }, 500)
        );
      }
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderGoalTracker();

    expect(
      await screen.findByText(/Failed to load goals\. Please try again\./i)
    ).toBeInTheDocument();

    expect(screen.queryByText(/No goals yet\./i)).not.toBeInTheDocument();

    const refreshBtn = screen.getByRole("button", {
      name: /Refresh commit goals/i,
    });
    expect(refreshBtn).toBeInTheDocument();
    expect(refreshBtn).not.toBeDisabled();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith("/api/goals");
    expect(fetchMock).not.toHaveBeenCalledWith("/api/goals/sync", {
      method: "POST",
    });
  });

  it("shows the empty-state hint when initial /api/goals succeeds with zero goals", async () => {
    const fetchMock = vi.fn().mockImplementation((input: RequestInfo | URL) => {
      if (String(input) === "/api/goals") {
        return Promise.resolve(jsonResponse({ goals: [] }, 200));
      }
      throw new Error(`Unexpected fetch: ${String(input)}`);
    });
    vi.stubGlobal("fetch", fetchMock);

    renderGoalTracker();

    expect(
      await screen.findByText(
        /No goals yet\. Set your first one below and it will update from your GitHub activity\./i
      )
    ).toBeInTheDocument();

    expect(screen.queryByText(/Failed to load goals/i)).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Loading weekly goals")
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: /^Goals$/i })
    ).toBeInTheDocument();
  });

  it("reveals the empty-state hint only after Refresh succeeds with an empty response", async () => {
    let goalsCallCount = 0;
    const fetchMock = vi
      .fn()
      .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/goals") {
          goalsCallCount += 1;
          if (goalsCallCount === 1) {
            return Promise.resolve(jsonResponse({ error: "DB down" }, 500));
          }
          return Promise.resolve(jsonResponse({ goals: [] }, 200));
        }
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return Promise.resolve(jsonResponse({}, 200));
        }
        throw new Error(`Unexpected fetch: ${url}`);
      });
    vi.stubGlobal("fetch", fetchMock);

    renderGoalTracker();

    expect(
      await screen.findByText(/Failed to load goals\. Please try again\./i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/No goals yet\./i)).not.toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Refresh commit goals/i })
    );

    expect(
      await screen.findByText(/No goals yet\. Set your first one below/i)
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(
        screen.queryByText(/Failed to load goals/i)
      ).not.toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledWith("/api/goals/sync", {
      method: "POST",
    });
    expect(goalsCallCount).toBe(2);
  });

  it("keeps the empty-state hint visible if an independent /api/goals/sync fails after an empty load", async () => {
    const fetchMock = vi
      .fn()
      .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/goals") {
          return Promise.resolve(jsonResponse({ goals: [] }, 200));
        }
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return Promise.resolve(
            jsonResponse({ error: "Sync rate limit" }, 500)
          );
        }
        throw new Error(`Unexpected fetch: ${url}`);
      });
    vi.stubGlobal("fetch", fetchMock);

    renderGoalTracker();

    expect(
      await screen.findByText(/No goals yet\. Set your first one below/i)
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Refresh commit goals/i })
    );

    expect(await screen.findByText(/Sync rate limit/i)).toBeInTheDocument();
    expect(
      screen.getByText(/No goals yet\. Set your first one below/i)
    ).toBeInTheDocument();
  });

  it("hides the empty-state hint again if a subsequent goals reload fails", async () => {
    let goalsCallCount = 0;
    const fetchMock = vi
      .fn()
      .mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url === "/api/goals") {
          goalsCallCount += 1;
          if (goalsCallCount === 1) {
            return Promise.resolve(jsonResponse({ goals: [] }, 200));
          }
          return Promise.resolve(jsonResponse({ error: "Timeout" }, 500));
        }
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return Promise.resolve(jsonResponse({}, 200));
        }
        throw new Error(`Unexpected fetch: ${url}`);
      });
    vi.stubGlobal("fetch", fetchMock);

    renderGoalTracker();

    expect(
      await screen.findByText(/No goals yet\. Set your first one below/i)
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Refresh commit goals/i })
    );

    expect(
      await screen.findByText(/Network error\. Failed to sync goals\./i)
    ).toBeInTheDocument();
    expect(screen.queryByText(/No goals yet\./i)).not.toBeInTheDocument();
  });
});
