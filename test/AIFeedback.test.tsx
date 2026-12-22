// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { AIFeedback } from "@/components/AIFeedback";
import React from "react";
import { NextIntlClientProvider } from "next-intl";
import messages from "../messages/en.json";

const IntlProvider = NextIntlClientProvider as React.ComponentType<{
  locale: string;
  messages: typeof messages;
  timeZone?: string;
  children?: React.ReactNode;
}>;

function renderFeedback() {
  return render(
    React.createElement(
      IntlProvider,
      { locale: "en", messages, timeZone: "UTC" },
      React.createElement(AIFeedback, {
        feature: "ai_mentor",
        outputKey: "weekly_summary:2026-12-22",
        source: "ai",
      })
    )
  );
}

function lastFetchBody() {
  const calls = vi.mocked(fetch).mock.calls;
  const init = calls[calls.length - 1][1] as RequestInit;
  return JSON.parse(init.body as string);
}

describe("AIFeedback component", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => ({
        ok: true,
        json: async () => ({ helpful: true }),
      }))
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("renders the prompt with keyboard-operable toggle buttons", () => {
    renderFeedback();
    expect(screen.getByText("Was this helpful?")).toBeInTheDocument();
    const helpful = screen.getByRole("button", { name: "Helpful" });
    const notHelpful = screen.getByRole("button", { name: "Not helpful" });
    expect(helpful).toHaveAttribute("aria-pressed", "false");
    expect(notHelpful).toHaveAttribute("aria-pressed", "false");
    // Real buttons: focusable and activatable with Enter/Space natively.
    helpful.focus();
    expect(helpful).toHaveFocus();
  });

  it("saves a helpful rating without a reason", async () => {
    renderFeedback();
    fireEvent.click(screen.getByRole("button", { name: "Helpful" }));
    await waitFor(() =>
      expect(screen.getByText("Thanks for the feedback")).toBeInTheDocument()
    );
    expect(fetch).toHaveBeenCalledWith(
      "/api/ai-feedback",
      expect.objectContaining({ method: "POST" })
    );
    expect(lastFetchBody()).toEqual({
      feature: "ai_mentor",
      outputKey: "weekly_summary:2026-12-22",
      helpful: true,
      reason: null,
      source: "ai",
      model: null,
    });
    expect(screen.getByRole("button", { name: "Helpful" })).toHaveAttribute(
      "aria-pressed",
      "true"
    );
  });

  it("reveals reason choices after not-helpful and saves the picked reason", async () => {
    renderFeedback();
    expect(screen.queryByText("Wrong numbers")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Not helpful" }));
    await waitFor(() =>
      expect(screen.getByText("Wrong numbers")).toBeInTheDocument()
    );
    expect(lastFetchBody()).toMatchObject({ helpful: false, reason: null });

    fireEvent.click(screen.getByRole("button", { name: "Wrong numbers" }));
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Wrong numbers" })
      ).toHaveAttribute("aria-pressed", "true")
    );
    expect(lastFetchBody()).toMatchObject({
      helpful: false,
      reason: "wrong_numbers",
    });
  });

  it("changing from not-helpful to helpful clears the reason", async () => {
    renderFeedback();
    fireEvent.click(screen.getByRole("button", { name: "Not helpful" }));
    await waitFor(() =>
      expect(screen.getByText("Too generic")).toBeInTheDocument()
    );
    fireEvent.click(screen.getByRole("button", { name: "Too generic" }));
    await waitFor(() =>
      expect(lastFetchBody()).toMatchObject({ reason: "too_generic" })
    );

    fireEvent.click(screen.getByRole("button", { name: "Helpful" }));
    await waitFor(() =>
      expect(lastFetchBody()).toMatchObject({ helpful: true, reason: null })
    );
    expect(screen.queryByText("Too generic")).not.toBeInTheDocument();
  });

  it("rolls back and shows an error when saving fails", async () => {
    vi.mocked(fetch).mockResolvedValue({
      ok: false,
      json: async () => ({ error: "nope" }),
    } as Response);
    renderFeedback();
    fireEvent.click(screen.getByRole("button", { name: "Helpful" }));
    await waitFor(() =>
      expect(
        screen.getByText("Could not save feedback. Please try again.")
      ).toBeInTheDocument()
    );
    expect(screen.getByRole("button", { name: "Helpful" })).toHaveAttribute(
      "aria-pressed",
      "false"
    );
  });
});
