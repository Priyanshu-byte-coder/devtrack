import "@testing-library/jest-dom/vitest";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import { syncDashboard } from "@/lib/dashboard-sync";
import messages from "../../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

const loadFailed = messages.goals.errors.loadFailed;
const syncFailed = messages.goals.errors.syncFailed;
const syncNetwork = messages.goals.errors.syncNetwork;
const emptyHint = messages.goals.empty;
const refreshLabel = messages.goals.refreshLabel;
const dismissError = messages.goals.dismissError;

function renderGoalTracker() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages} timeZone="UTC">
      <GoalTracker />
    </NextIntlClientProvider>
  );
}

describe("GoalTracker load states", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("shows the load error and hides the empty hint when loading goals fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/goals") {
          return new Response(null, { status: 500 });
        }
        throw new Error(`Unexpected request: ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(`⚠️ ${loadFailed}`)).toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: refreshLabel })).toBeEnabled();
  });

  it("shows the empty hint after a successful load that returned no goals", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/goals") {
          return Response.json({ goals: [] });
        }
        throw new Error(`Unexpected request: ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(emptyHint)).toBeInTheDocument();
    expect(screen.queryByText(`⚠️ ${loadFailed}`)).not.toBeInTheDocument();
  });

  it("shows the empty hint after retrying a failed load that then returns no goals", async () => {
    let goalsStatus = 500;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/goals/sync" && init?.method === "POST") {
          goalsStatus = 200;
          return Response.json({});
        }
        if (url === "/api/goals") {
          return goalsStatus === 200
            ? Response.json({ goals: [] })
            : new Response(null, { status: goalsStatus });
        }
        throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(`⚠️ ${loadFailed}`)).toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: refreshLabel }));

    await waitFor(() => {
      expect(screen.getByText(emptyHint)).toBeInTheDocument();
    });
    expect(screen.queryByText(`⚠️ ${loadFailed}`)).not.toBeInTheDocument();
  });

  it("keeps the empty hint hidden after dismissing a failed initial load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/goals") {
          return new Response(null, { status: 500 });
        }
        throw new Error(`Unexpected request: ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(`⚠️ ${loadFailed}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: dismissError }));

    expect(screen.queryByText(`⚠️ ${loadFailed}`)).not.toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: refreshLabel })).toBeEnabled();
  });

  it("hides the empty hint when a refresh fails after a successful empty load", async () => {
    let goalsOk = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return Response.json({});
        }
        if (url === "/api/goals") {
          return goalsOk
            ? Response.json({ goals: [] })
            : new Response(null, { status: 500 });
        }
        throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(emptyHint)).toBeInTheDocument();

    goalsOk = false;
    fireEvent.click(screen.getByRole("button", { name: refreshLabel }));

    expect(await screen.findByText(`⚠️ ${syncNetwork}`)).toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: refreshLabel })).toBeEnabled();
  });

  it("hides the empty hint when refresh sync fails after a successful empty load", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return new Response(null, { status: 500 });
        }
        if (url === "/api/goals") {
          return Response.json({ goals: [] });
        }
        throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(emptyHint)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: refreshLabel }));

    expect(await screen.findByText(`⚠️ ${syncFailed}`)).toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();
  });

  it("shows the empty hint again after dismissing a sync error that did not reload goals", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return new Response(null, { status: 500 });
        }
        if (url === "/api/goals") {
          return Response.json({ goals: [] });
        }
        throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(emptyHint)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: refreshLabel }));

    expect(await screen.findByText(`⚠️ ${syncFailed}`)).toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: dismissError }));

    expect(screen.queryByText(`⚠️ ${syncFailed}`)).not.toBeInTheDocument();
    expect(screen.getByText(emptyHint)).toBeInTheDocument();
  });

  it("hides the empty hint when a dashboard refresh fails after a successful empty load", async () => {
    let goalsOk = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (url === "/api/goals") {
          return goalsOk
            ? Response.json({ goals: [] })
            : new Response(null, { status: 500 });
        }
        throw new Error(`Unexpected request: ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(emptyHint)).toBeInTheDocument();

    goalsOk = false;
    await act(async () => {
      await expect(syncDashboard()).rejects.toThrow();
    });

    expect(await screen.findByText(`⚠️ ${syncFailed}`)).toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();
  });

  it("keeps the empty hint hidden after dismissing a failed reload", async () => {
    let goalsOk = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return Response.json({});
        }
        if (url === "/api/goals") {
          return goalsOk
            ? Response.json({ goals: [] })
            : new Response(null, { status: 500 });
        }
        throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(emptyHint)).toBeInTheDocument();

    goalsOk = false;
    fireEvent.click(screen.getByRole("button", { name: refreshLabel }));

    expect(await screen.findByText(`⚠️ ${syncNetwork}`)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: dismissError }));

    expect(screen.queryByText(`⚠️ ${syncNetwork}`)).not.toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();
  });

  it("shows the empty hint again after a successful retry following a failed reload", async () => {
    let goalsOk = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url === "/api/goals/sync" && init?.method === "POST") {
          return Response.json({});
        }
        if (url === "/api/goals") {
          return goalsOk
            ? Response.json({ goals: [] })
            : new Response(null, { status: 500 });
        }
        throw new Error(`Unexpected request: ${init?.method ?? "GET"} ${url}`);
      })
    );

    renderGoalTracker();

    expect(await screen.findByText(emptyHint)).toBeInTheDocument();

    goalsOk = false;
    fireEvent.click(screen.getByRole("button", { name: refreshLabel }));
    expect(await screen.findByText(`⚠️ ${syncNetwork}`)).toBeInTheDocument();
    expect(screen.queryByText(emptyHint)).not.toBeInTheDocument();

    goalsOk = true;
    fireEvent.click(screen.getByRole("button", { name: refreshLabel }));

    await waitFor(() => {
      expect(screen.getByText(emptyHint)).toBeInTheDocument();
    });
    expect(screen.queryByText(`⚠️ ${syncNetwork}`)).not.toBeInTheDocument();
  });
});
