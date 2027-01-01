import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import { toast } from "sonner";
import WebhookManager from "@/components/webhook/WebhookManager";
import enMessages from "../messages/en.json";
import esMessages from "../messages/es.json";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

const LIST = "/api/webhooks/custom";
const LOAD_ERROR = "Couldn't load your webhooks. Try again.";

const webhook = (id: string, name: string) => ({
  id,
  name,
  url: `https://example.com/${id}`,
  events: ["goal.completed"],
  is_enabled: true,
  created_at: "2026-12-01T10:00:00.000Z",
  updated_at: "2026-12-01T10:00:00.000Z",
});
const alpha = webhook("wh-a", "Alpha");
const beta = webhook("wh-b", "Beta");

const serverError = () =>
  Promise.resolve(Response.json({ error: "Failed" }, { status: 500 }));
const networkError = () => Promise.reject(new TypeError("Failed to fetch"));

describe("WebhookManager when a request fails", () => {
  /** Replies that replace the working server's, keyed by "METHOD url". */
  let replies: Record<string, () => Promise<Response>>;
  const fetchMock = vi.fn((url: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    const reply = replies[`${method} ${url}`];
    if (reply) return reply();
    if (url === LIST) {
      return Promise.resolve(Response.json({ webhooks: [alpha, beta] }));
    }
    if (url.endsWith("/test")) {
      return Promise.resolve(Response.json({ success: true }));
    }
    const config = url.startsWith(`${LIST}/wh-a`) ? alpha : beta;
    return Promise.resolve(
      Response.json({ webhook: config, recentDeliveries: [] })
    );
  });

  beforeEach(() => {
    replies = {};
    vi.clearAllMocks();
    vi.stubGlobal("fetch", fetchMock);
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  async function renderManager(locale = "en", messages = enMessages) {
    await act(async () => {
      render(
        <NextIntlClientProvider locale={locale} messages={messages}>
          <WebhookManager />
        </NextIntlClientProvider>
      );
    });
  }

  const click = (element: HTMLElement) =>
    act(async () => {
      fireEvent.click(element);
    });

  /** Clicks a button in the list; 0 is Alpha's and 1 is Beta's. */
  const clickInRow = (name: string, row: number) =>
    click(screen.getAllByRole("button", { name })[row]);

  const confirm = (name: string) =>
    click(within(screen.getByRole("dialog")).getByRole("button", { name }));

  it.each([
    ["a 500", serverError],
    ["a network error", networkError],
  ])("doesn't say there are no webhooks after %s", async (_name, reply) => {
    replies[`GET ${LIST}`] = reply;
    await renderManager();

    expect(screen.getByRole("alert")).toHaveTextContent(LOAD_ERROR);
    expect(
      screen.queryByText("No webhooks configured yet")
    ).not.toBeInTheDocument();

    replies = {};
    await click(screen.getByRole("button", { name: "Try again" }));
    expect(screen.getByText("Alpha")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it.each([
    ["a 500", serverError],
    ["a network error", networkError],
  ])("says the webhook wasn't deleted after %s", async (_name, reply) => {
    replies[`DELETE ${LIST}/wh-a`] = reply;
    await renderManager();
    await clickInRow("View details", 0);
    await clickInRow("Delete webhook", 0);
    await confirm("Delete Webhook");

    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't delete the webhook. Try again."
    );
    // It still exists, so its open details stay open.
    expect(screen.getByText("Webhook Details: Alpha")).toBeInTheDocument();
  });

  it.each([
    ["a 500", serverError],
    ["a network error", networkError],
  ])("says the webhook wasn't disabled after %s", async (_name, reply) => {
    replies[`PATCH ${LIST}/wh-a`] = reply;
    await renderManager();
    await clickInRow("Disable webhook", 0);

    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't update the webhook. Try again."
    );
  });

  it.each([
    ["a 500", serverError],
    ["a network error", networkError],
  ])("says the secret wasn't rotated after %s", async (_name, reply) => {
    replies[`POST ${LIST}/wh-a/rotate-secret`] = reply;
    await renderManager();
    await clickInRow("View details", 0);
    await click(screen.getByRole("button", { name: "Rotate Secret" }));
    await confirm("Rotate Secret");

    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't rotate the secret. Try again."
    );
  });

  it("doesn't leave another webhook's details open when loading fails", async () => {
    replies[`GET ${LIST}/wh-b`] = serverError;
    await renderManager();
    await clickInRow("View details", 0);
    await clickInRow("View details", 1);

    // "Rotate Secret" under Alpha's name would have rotated Beta's secret.
    expect(
      screen.queryByText("Webhook Details: Alpha")
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Rotate Secret" })
    ).not.toBeInTheDocument();
    expect(toast.error).toHaveBeenCalledWith(
      "Couldn't load the webhook's details. Try again."
    );
  });

  it("ignores details that arrive after another webhook was opened", async () => {
    let answerAlpha: (response: Response) => void = () => {};
    replies[`GET ${LIST}/wh-a`] = () =>
      new Promise((resolve) => {
        answerAlpha = resolve;
      });
    await renderManager();
    await clickInRow("View details", 0);
    await clickInRow("View details", 1);
    await act(async () => {
      answerAlpha(Response.json({ webhook: alpha, recentDeliveries: [] }));
    });

    expect(screen.getByText("Webhook Details: Beta")).toBeInTheDocument();
  });

  it("keeps the result of a test sent from the details", async () => {
    await renderManager();
    await clickInRow("View details", 0);
    await click(screen.getByRole("button", { name: "Send Test" }));

    expect(screen.getByText("Test delivery successful")).toBeInTheDocument();
  });

  it.each([
    ["en", enMessages],
    ["es", esMessages],
  ])("says so when the test never reached the host (%s)", async (locale, m) => {
    replies[`POST ${LIST}/wh-a/test`] = () =>
      Promise.resolve(Response.json({ success: false, error: "fetch failed" }));
    await renderManager(locale, m);
    const t = m.settings.webhooks;
    await clickInRow(t.viewDetails, 0);
    await click(screen.getByRole("button", { name: t.sendTest }));

    expect(screen.getByText(t.testFailed)).toBeInTheDocument();
    expect(screen.queryByText(/fetch failed|HTTP/)).not.toBeInTheDocument();
  });

  it("shows the status when the host refused the test", async () => {
    replies[`POST ${LIST}/wh-a/test`] = () =>
      Promise.resolve(Response.json({ success: false, statusCode: 503 }));
    await renderManager();
    await clickInRow("View details", 0);
    await click(screen.getByRole("button", { name: "Send Test" }));

    expect(screen.getByText("Failed (HTTP 503)")).toBeInTheDocument();
  });

  it("shows no error when every request works", async () => {
    await renderManager();
    await clickInRow("View details", 0);
    await clickInRow("Disable webhook", 0);
    await clickInRow("Delete webhook", 1);
    await confirm("Delete Webhook");

    expect(toast.error).not.toHaveBeenCalled();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Webhook Details: Alpha")).toBeInTheDocument();
  });
});
