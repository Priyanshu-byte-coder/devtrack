import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  render,
  screen,
  fireEvent,
  waitFor,
  cleanup,
  within,
} from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import WebhookManager from "../../src/components/webhook/WebhookManager";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));


import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";

import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";



function renderWithIntl(ui: React.ReactElement) {
  return render(
    <NextIntlClientProvider locale="en" messages={enMessages}>
      {ui}
    </NextIntlClientProvider>
  );
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const mockWebhook = {
  id: "wh-1",
  name: "CI Alerts",
  url: "https://example.com/hooks/ci",
  events: ["push", "pull_request"],
  is_enabled: true,
  created_at: "2026-11-20T10:00:00.000Z",
  updated_at: "2026-11-20T10:00:00.000Z",
};

describe("WebhookManager confirm modals", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    let listCalls = 0;
    fetchMock.mockImplementation((input: unknown, init?: RequestInit) => {
      const url = String(input);
      const method = init?.method ?? "GET";
      if (url === "/api/webhooks/custom" && method === "GET") {
        listCalls += 1;
        return Promise.resolve(
          jsonResponse({ webhooks: listCalls === 1 ? [mockWebhook] : [] }),
        );
      }
      if (url === "/api/webhooks/custom/wh-1" && method === "GET") {
        return Promise.resolve(
          jsonResponse({ webhook: mockWebhook, recentDeliveries: [] }),
        );
      }
      if (url === "/api/webhooks/custom/wh-1" && method === "DELETE") {
        return Promise.resolve(jsonResponse({ success: true }));
      }
      if (
        url === "/api/webhooks/custom/wh-1/rotate-secret" &&
        method === "POST"
      ) {
        return Promise.resolve(jsonResponse({ secretKey: "whsec_new_123" }));
      }
      return Promise.resolve(jsonResponse({ error: "Not found" }, 404));
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  async function renderWithWebhook() {
    renderWithIntl(<WebhookManager />);
    await waitFor(() =>
      expect(screen.getByText("CI Alerts")).toBeInTheDocument(),
    );
  }

  it("asks for confirmation before deleting, and cancels without a request", async () => {
    await renderWithWebhook();

    fireEvent.click(screen.getByTitle("Delete webhook"));

    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText(
        "Are you sure you want to delete this webhook? This action cannot be undone.",
      ),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/webhooks/custom/wh-1", {
      method: "DELETE",
    });

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Keep Webhook" }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.getByText("CI Alerts")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith("/api/webhooks/custom/wh-1", {
      method: "DELETE",
    });
  });

  it("deletes the webhook after confirming in the modal", async () => {
    await renderWithWebhook();

    fireEvent.click(screen.getByTitle("Delete webhook"));
    const dialog = screen.getByRole("dialog");
    fireEvent.click(
      within(dialog).getByRole("button", { name: "Delete Webhook" }),
    );

    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith("/api/webhooks/custom/wh-1", {
        method: "DELETE",
      }),
    );
    await waitFor(() =>
      expect(screen.queryByText("CI Alerts")).not.toBeInTheDocument(),
    );
  });

  it("asks for confirmation before rotating, and rotates after confirming", async () => {
    await renderWithWebhook();

    fireEvent.click(screen.getByTitle("View details"));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Rotate Secret" }),
      ).toBeInTheDocument(),
    );

    fireEvent.click(screen.getByRole("button", { name: "Rotate Secret" }));
    const dialog = screen.getByRole("dialog");
    expect(
      within(dialog).getByText("Your endpoint will need to use the new key."),
    ).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/webhooks/custom/wh-1/rotate-secret",
      { method: "POST" },
    );

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Rotate Secret" }),
    );
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/webhooks/custom/wh-1/rotate-secret",
        { method: "POST" },
      ),
    );
    await waitFor(() =>
      expect(screen.getByText("whsec_new_123")).toBeInTheDocument(),
    );
  });

  it("shows both confirm dialogs in the user's language", async () => {
    const es = esMessages.settings.webhooks;
    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <WebhookManager />
      </NextIntlClientProvider>
    );
    await waitFor(() =>
      expect(screen.getByText("CI Alerts")).toBeInTheDocument()
    );

    fireEvent.click(screen.getByTitle(es.deleteWebhook));
    let dialog = screen.getByRole("dialog");
    // In Spanish the title and the confirm button read the same.
    expect(within(dialog).getAllByText(es.deleteDialog.title)).toHaveLength(2);
    expect(
      within(dialog).getByText(es.deleteDialog.message)
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: es.deleteDialog.confirm })
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText("Delete Webhook")
    ).not.toBeInTheDocument();
    fireEvent.click(
      within(dialog).getByRole("button", { name: es.deleteDialog.cancel })
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    fireEvent.click(screen.getByTitle(es.viewDetails));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: es.rotateSecret })
      ).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: es.rotateSecret }));
    dialog = screen.getByRole("dialog");
    expect(within(dialog).getByText(es.rotateDialog.title)).toBeInTheDocument();
    expect(
      within(dialog).getByText(es.rotateDialog.message)
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: es.cancel })
    ).toBeInTheDocument();
    expect(
      within(dialog).queryByText("Rotate Secret Key")
    ).not.toBeInTheDocument();
  });
});  
describe("WebhookManager", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.clearAllMocks();
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  it("renders empty state when no webhooks exist", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ webhooks: [] }));

    renderWithIntl(<WebhookManager />);

    await waitFor(() => {
      expect(screen.getByText("Outbound Webhooks")).toBeInTheDocument();
      expect(
        screen.getByText(
          "Receive HTTP POST requests when DevTrack activity events occur"
        )
      ).toBeInTheDocument();
      expect(
        screen.getByText("No webhooks configured yet")
      ).toBeInTheDocument();
    });

    expect(
      screen.getByRole("button", { name: "Add Webhook" })
    ).toBeInTheDocument();
  });

  it("renders existing webhooks when returned by API", async () => {
    const mockWebhooks = [
      {
        id: "wh_123",
        name: "My Discord Webhook",
        url: "https://discord.com/api/webhooks/123/xyz",
        events: ["streak.milestone_reached"],
        is_enabled: true,
        created_at: "2026-11-20T10:00:00Z",
        updated_at: "2026-11-20T10:00:00Z",
      },
    ];

    fetchMock.mockResolvedValueOnce(jsonResponse({ webhooks: mockWebhooks }));

    renderWithIntl(<WebhookManager />);

    await waitFor(() => {
      expect(screen.getByText("My Discord Webhook")).toBeInTheDocument();
      expect(
        screen.getByText("https://discord.com/api/webhooks/123/xyz")
      ).toBeInTheDocument();
      expect(screen.getByTitle("Send test payload")).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Disable webhook" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "View details" })
      ).toBeInTheDocument();
      expect(
        screen.getByRole("button", { name: "Delete webhook" })
      ).toBeInTheDocument();
    });
  });

  it("opens create form modal and submits a new webhook", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ webhooks: [] }));

    renderWithIntl(<WebhookManager />);

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: "Add Webhook" })
      ).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Add Webhook" }));

    expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Payload URL")).toBeInTheDocument();

    // Fill form
    fireEvent.change(screen.getByPlaceholderText("My Dashboard Integration"), {
      target: { value: "Slack Alerts" },
    });
    fireEvent.change(
      screen.getByPlaceholderText("https://your-server.com/webhook"),
      {
        target: { value: "https://hooks.slack.com/services/abc" },
      }
    );

    // Select an event checkbox
    const eventCheckbox = screen.getByLabelText("Streak Milestone Reached");
    fireEvent.click(eventCheckbox);

    // Mock create response
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        webhook: {
          id: "wh_new",
          name: "Slack Alerts",
          url: "https://hooks.slack.com/services/abc",
          events: ["streak.milestone_reached"],
          is_enabled: true,
        },
        secretKey: "whsec_test_secret_123",
      })
    );

    // Mock reload webhooks call
    fetchMock.mockResolvedValueOnce(
      jsonResponse({
        webhooks: [
          {
            id: "wh_new",
            name: "Slack Alerts",
            url: "https://hooks.slack.com/services/abc",
            events: ["streak.milestone_reached"],
            is_enabled: true,
            created_at: "2026-11-29T10:00:00Z",
            updated_at: "2026-11-29T10:00:00Z",
          },
        ],
      })
    );

    const submitBtn = screen.getByRole("button", { name: "Create Webhook" });
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(screen.getByText("Webhook Created!")).toBeInTheDocument();
      expect(screen.getByText("whsec_test_secret_123")).toBeInTheDocument();
      expect(screen.getByText("Slack Alerts")).toBeInTheDocument();
    });
  });
});
