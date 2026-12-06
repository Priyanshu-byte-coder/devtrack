import React from "react";
import "@testing-library/jest-dom/vitest";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import enMessages from "../../messages/en.json";
import esMessages from "../../messages/es.json";
import ClaimProfileButton from "../../src/components/profile/ClaimProfileButton";

const pushMock = vi.fn();
const refreshMock = vi.fn();
const refetchMock = vi.fn();
const toastSuccessMock = vi.fn();
const toastErrorMock = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({
    push: pushMock,
    refresh: refreshMock,
  }),
}));

vi.mock("@/hooks/useUserSettings", () => ({
  useUserSettings: () => ({
    refetch: refetchMock,
  }),
}));

vi.mock("sonner", () => ({
  toast: {
    success: (...args: unknown[]) => toastSuccessMock(...args),
    error: (...args: unknown[]) => toastErrorMock(...args),
  },
}));

describe("ClaimProfileButton", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    refetchMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("renders translated label and publishes profile on click", async () => {
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ ok: true }), { status: 200 })
        )
    );

    render(
      <NextIntlClientProvider locale="en" messages={enMessages}>
        <ClaimProfileButton login="OctoCat" />
      </NextIntlClientProvider>
    );

    const button = screen.getByRole("button", {
      name: enMessages.claim.publishButton,
    });
    fireEvent.click(button);

    await waitFor(() => {
      expect(toastSuccessMock).toHaveBeenCalledWith(
        enMessages.claim.publishSuccess
      );
    });
    expect(pushMock).toHaveBeenCalledWith("/u/octocat");
    expect(refreshMock).toHaveBeenCalled();
  });

  it("renders Spanish translations and shows translated error toast on failure", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 500 }))
    );

    render(
      <NextIntlClientProvider locale="es" messages={esMessages}>
        <ClaimProfileButton login="OctoCat" />
      </NextIntlClientProvider>
    );

    const button = screen.getByRole("button", {
      name: esMessages.claim.publishButton,
    });
    fireEvent.click(button);

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith(
        esMessages.claim.publishError
      );
    });
    expect(button).not.toBeDisabled();
  });
});
