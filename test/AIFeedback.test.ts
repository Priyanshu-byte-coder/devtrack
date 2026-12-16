// @vitest-environment jsdom
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, afterEach, vi } from "vitest";
import React from "react";
import { NextIntlClientProvider } from "next-intl";
import { AIFeedback } from "@/components/AIFeedback";
import messages from "../messages/en.json";

const IntlProvider = NextIntlClientProvider as React.ComponentType<{
  locale: string;
  messages: typeof messages;
  children?: React.ReactNode;
}>;

function renderFeedback(ok: boolean) {
  const fetchMock = vi.fn().mockResolvedValue({ ok });
  vi.stubGlobal("fetch", fetchMock);
  render(
    React.createElement(
      IntlProvider,
      { locale: "en", messages },
      React.createElement(AIFeedback, {
        feature: "ai_mentor_summary",
        outputKey: "key",
        source: "ai",
      })
    )
  );
  return fetchMock;
}

const sent = (fetchMock: ReturnType<typeof vi.fn>, call: number) =>
  JSON.parse(fetchMock.mock.calls[call][1].body);

describe("AIFeedback", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("saves a thumbs down, then the reason", async () => {
    const fetchMock = renderFeedback(true);
    fireEvent.click(screen.getByRole("button", { name: "Not helpful" }));
    await screen.findByText("Thanks for the feedback");
    fireEvent.click(screen.getByRole("button", { name: "Too generic" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sent(fetchMock, 0)).toMatchObject({ rating: "down", reason: null });
    expect(sent(fetchMock, 1)).toMatchObject({ reason: "too_generic" });
  });

  it("undoes the selection when saving fails", async () => {
    renderFeedback(false);
    const up = screen.getByRole("button", { name: "Helpful" });
    fireEvent.click(up);

    await screen.findByText("Could not save. Try again.");
    expect(up).toHaveAttribute("aria-pressed", "false");
  });
});
