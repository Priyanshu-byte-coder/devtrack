import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import { afterEach, describe, expect, it, vi } from "vitest";
import GoalTracker from "@/components/GoalTracker";
import messages from "../../messages/en.json";

vi.mock("next-auth/react", () => ({
  useSession: () => ({ data: { githubLogin: "octocat" } }),
}));

const loadFailed = messages.goals.errors.loadFailed;
const emptyHint = messages.goals.empty;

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
    expect(
      screen.getByRole("button", { name: messages.goals.refreshLabel })
    ).toBeEnabled();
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

    screen.getByRole("button", { name: messages.goals.refreshLabel }).click();

    await waitFor(() => {
      expect(screen.getByText(emptyHint)).toBeInTheDocument();
    });
    expect(screen.queryByText(`⚠️ ${loadFailed}`)).not.toBeInTheDocument();
  });
});
