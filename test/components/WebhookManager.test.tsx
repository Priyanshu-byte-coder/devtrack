import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import WebhookManager from "../../src/components/webhook/WebhookManager";
import enMessages from "../../messages/en.json";

vi.mock("sonner", () => ({
  toast: {
    success: vi.fn(),
    error: vi.fn(),
  },
}));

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
