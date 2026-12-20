import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import messages from "../../messages/en.json";
import GitLabConnection from "@/components/settings/GitLabConnection";

const t = messages.settings.gitlab;

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function renderSection() {
  return render(
    <NextIntlClientProvider locale="en" messages={messages}>
      <GitLabConnection />
    </NextIntlClientProvider>
  );
}

describe("GitLabConnection", () => {
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("connects a token and clears the field", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ connected: false }))
      .mockResolvedValueOnce(
        jsonResponse({ connected: true, username: "alice-gl" })
      );
    renderSection();

    const input = await screen.findByLabelText(t.tokenLabel);
    expect(screen.getByRole("link", { name: t.createToken })).toHaveAttribute(
      "href",
      expect.stringContaining("scopes=read_api")
    );
    fireEvent.change(input, { target: { value: "glpat-good" } });
    fireEvent.click(screen.getByRole("button", { name: t.connect }));

    expect(
      await screen.findByText("Connected as alice-gl")
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/integrations/gitlab", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "glpat-good" }),
    });
    expect(screen.queryByLabelText(t.tokenLabel)).not.toBeInTheDocument();
  });

  it("explains a rejected token and keeps the form", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse({ connected: false }))
      .mockResolvedValueOnce(jsonResponse({ error: "rejected" }, 400));
    renderSection();

    fireEvent.change(await screen.findByLabelText(t.tokenLabel), {
      target: { value: "glpat-bad" },
    });
    fireEvent.click(screen.getByRole("button", { name: t.connect }));

    expect(await screen.findByRole("alert")).toHaveTextContent(t.invalidToken);
    expect(screen.getByLabelText(t.tokenLabel)).toBeInTheDocument();
  });

  it("disables Connect until a token is entered", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ connected: false }));
    renderSection();

    await screen.findByLabelText(t.tokenLabel);
    expect(screen.getByRole("button", { name: t.connect })).toBeDisabled();
  });

  it("disconnects a connected account", async () => {
    fetchMock
      .mockResolvedValueOnce(
        jsonResponse({ connected: true, username: "alice-gl" })
      )
      .mockResolvedValueOnce(jsonResponse({ connected: false }));
    renderSection();

    fireEvent.click(await screen.findByRole("button", { name: t.disconnect }));

    expect(await screen.findByLabelText(t.tokenLabel)).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith("/api/integrations/gitlab", {
      method: "DELETE",
    });
  });

  it("shows an error when the connection can't be loaded", async () => {
    fetchMock.mockResolvedValueOnce(jsonResponse({ error: "down" }, 500));
    renderSection();

    expect(await screen.findByRole("alert")).toHaveTextContent(t.loadFailed);
  });
});
