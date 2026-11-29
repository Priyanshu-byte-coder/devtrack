import "@testing-library/jest-dom/vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import WebhookManager from "@/components/webhook/WebhookManager";

vi.mock("@/hooks/useCopyToClipboard", () => ({
  useCopyToClipboard: () => ({
    copy: vi.fn().mockResolvedValue(true),
    isCopied: () => false,
  }),
}));

vi.mock("@/components/ui/copy-feedback", () => ({
  CopyFeedback: ({ label }: { label?: string }) => <span>{label ?? "Copy"}</span>,
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn() },
}));

const webhook = {
  id: "webhook-1",
  name: "Build notifications",
  url: "https://example.com/webhook",
  events: ["goal.completed"],
  is_enabled: true,
  created_at: "2026-11-01T10:00:00.000Z",
  updated_at: "2026-11-01T10:00:00.000Z",
};

function jsonResponse(body: unknown, status = 200) {
  return Promise.resolve(
    new Response(JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    })
  );
}

describe("WebhookManager confirmations", () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockImplementation((input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url === "/api/webhooks/custom" && (!init || init.method === "GET")) {
        return jsonResponse({ webhooks: [webhook] });
      }
      if (url === "/api/webhooks/custom/webhook-1" && init?.method === "DELETE") {
        return jsonResponse({}, 200);
      }
      if (url === "/api/webhooks/custom/webhook-1" && !init) {
        return jsonResponse({ config: webhook, deliveries: [] });
      }
      if (url.endsWith("/rotate-secret") && init?.method === "POST") {
        return jsonResponse({ secretKey: "rotated-secret" });
      }
      return jsonResponse({}, 200);
    });
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("keeps a webhook when deletion is cancelled", async () => {
    render(<WebhookManager />);

    expect(await screen.findByText("Build notifications")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Delete webhook"));

    expect(screen.getByRole("dialog")).toHaveTextContent("permanently deletes");
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

    expect(screen.getByText("Build notifications")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/webhooks/custom/webhook-1",
      expect.objectContaining({ method: "DELETE" })
    );
  });

  it("deletes the webhook only after confirmation", async () => {
    render(<WebhookManager />);

    expect(await screen.findByText("Build notifications")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("Delete webhook"));
    fireEvent.click(
      within(screen.getByRole("dialog")).getByRole("button", {
        name: "Delete webhook",
      })
    );

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/webhooks/custom/webhook-1",
        expect.objectContaining({ method: "DELETE" })
      );
    });
    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
  });

  it("requires confirmation before rotating the webhook secret", async () => {
    render(<WebhookManager />);

    expect(await screen.findByText("Build notifications")).toBeInTheDocument();
    fireEvent.click(screen.getByTitle("View details"));
    expect(await screen.findByText("Webhook Details: Build notifications")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Rotate Secret" }));
    expect(screen.getByRole("dialog")).toHaveTextContent("A new secret will be generated");
    expect(fetchMock).not.toHaveBeenCalledWith(
      "/api/webhooks/custom/webhook-1/rotate-secret",
      expect.objectContaining({ method: "POST" })
    );

    fireEvent.click(screen.getByRole("button", { name: "Rotate secret" }));
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/webhooks/custom/webhook-1/rotate-secret",
        expect.objectContaining({ method: "POST" })
      );
    });
  });
});
