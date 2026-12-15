import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";
import { afterEach, describe, expect, it, vi } from "vitest";
import JiraWidget from "../../src/components/JiraWidget";

function renderWithIntl() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <JiraWidget />
    </NextIntlClientProvider>
  );
}

function stubFetch(status: number, payload: unknown) {
  const res = {
    ok: status >= 200 && status < 300,
    status,
    json: async () => payload,
  } as unknown as Response;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(res));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("JiraWidget", () => {
  it("renders metrics and recent issues for a connected account", async () => {
    stubFetch(200, {
      metrics: {
        total: 3,
        toDo: 1,
        inProgress: 1,
        done: 1,
        avgTimeToClose: 10,
      },
      recentIssues: [
        {
          key: "DEV-1",
          summary: "Fix the login redirect",
          status: "In Progress",
          statusCategory: "indeterminate",
          created: "2026-12-01T00:00:00.000Z",
          updated: "2026-12-02T00:00:00.000Z",
          resolved: null,
          assignee: "ada",
          priority: "High",
        },
      ],
    });
    renderWithIntl();
    expect(await screen.findByText("DEV-1")).toBeInTheDocument();
    expect(screen.getByText("Fix the login redirect")).toBeInTheDocument();
    expect(screen.getByText("3")).toBeInTheDocument();
  });

  it("shows the not-connected state on a 404", async () => {
    stubFetch(404, { error: "No Jira account connected" });
    renderWithIntl();
    const link = await screen.findByRole("link", {
      name: "Connect Jira in Settings",
    });
    expect(link).toHaveAttribute("href", "/dashboard/settings");
  });

  it("treats a 200 without metrics (e2e stub) as not connected", async () => {
    stubFetch(200, null);
    renderWithIntl();
    expect(
      await screen.findByRole("link", { name: "Connect Jira in Settings" })
    ).toBeInTheDocument();
  });
});
