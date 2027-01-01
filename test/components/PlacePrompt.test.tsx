import React from "react";
import "@testing-library/jest-dom/vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { NextIntlClientProvider } from "next-intl";
import type { ReactNode } from "react";
import en from "../../messages/en.json";

vi.mock("@/components/Link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: React.AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import PlacePrompt, {
  PLACE_PROMPT_KEY,
  promptFor,
} from "../../src/components/dashboard/PlacePrompt";

/** The page around the component gives it its messages. */
const wrapper = ({ children }: { children: ReactNode }) => (
  <NextIntlClientProvider locale="en" messages={en} timeZone="UTC">
    {children}
  </NextIntlClientProvider>
);

const OLD_PLAYER = "2025-01-01T00:00:00.000Z";

const empty = {
  available: true as const,
  country: null,
  region: null,
  city: null,
  college: null,
};

function mockPlace(body: unknown, ok = true) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status: ok ? 200 : 500,
    json: async () => body,
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

describe("promptFor", () => {
  it("says nothing about a place the player saved", () => {
    expect(promptFor({ ...empty, country: "IN", source: "user" }).kind).toBe(
      "none"
    );
  });

  it("asks to check a place filled from GitHub", () => {
    expect(
      promptFor({
        ...empty,
        country: "IN",
        region: "Gujarat",
        city: "Ahmedabad",
        college: "Nirma University",
        source: "github",
      })
    ).toEqual({
      kind: "filled",
      place: "Ahmedabad, Gujarat, India",
      college: "Nirma University",
    });
  });

  it("asks to set an empty place, naming the GitHub location but not a guessed college", () => {
    expect(
      promptFor({
        ...empty,
        source: null,
        suggestion: { country: "DE", city: "Berlin", college: "Some Uni" },
      })
    ).toEqual({ kind: "empty", hint: "Berlin, Germany" });
    expect(promptFor({ ...empty, suggestion: {} })).toEqual({
      kind: "empty",
      hint: null,
    });
  });

  it("stays quiet when places aren't available", () => {
    expect(promptFor({ available: false }).kind).toBe("none");
  });
});

describe("PlacePrompt", () => {
  beforeEach(() => {
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("shows the place filled from GitHub and remembers 'Looks right'", async () => {
    mockPlace({ ...empty, country: "IN", city: "Pune", source: "github" });
    render(<PlacePrompt publicSince={OLD_PLAYER} />, { wrapper });

    expect(await screen.findByText("Pune, India")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Change" })).toHaveAttribute(
      "href",
      "/dashboard/settings#settings-leaderboard"
    );

    fireEvent.click(screen.getByRole("button", { name: "Looks right" }));
    expect(screen.queryByText("Pune, India")).not.toBeInTheDocument();
    expect(localStorage.getItem(PLACE_PROMPT_KEY)).toBe("filled");
  });

  it("asks a player with no place to set one", async () => {
    mockPlace({ ...empty, suggestion: { country: "IN", region: "Gujarat" } });
    render(<PlacePrompt publicSince={OLD_PLAYER} />, { wrapper });

    expect(
      await screen.findByRole("link", { name: "Set my place" })
    ).toBeInTheDocument();
    expect(screen.getByText("Gujarat, India")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(
      screen.queryByRole("link", { name: "Set my place" })
    ).not.toBeInTheDocument();
    expect(localStorage.getItem(PLACE_PROMPT_KEY)).toBe("empty");
  });

  it("doesn't ask the server again once dismissed", () => {
    localStorage.setItem(PLACE_PROMPT_KEY, "empty");
    const fetchMock = mockPlace(empty);
    render(<PlacePrompt publicSince={OLD_PLAYER} />, { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stops for good once the player saved a place in Settings", async () => {
    const fetchMock = mockPlace({ ...empty, country: "IN", source: "user" });
    const { container } = render(<PlacePrompt publicSince={OLD_PLAYER} />, {
      wrapper,
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    await waitFor(() =>
      expect(localStorage.getItem(PLACE_PROMPT_KEY)).toBe("done")
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("waits while the new-player welcome banner is showing", () => {
    const fetchMock = mockPlace(empty);
    render(<PlacePrompt publicSince={new Date().toISOString()} />, { wrapper });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("stays hidden when the request fails", async () => {
    const fetchMock = mockPlace({}, false);
    const { container } = render(<PlacePrompt publicSince={OLD_PLAYER} />, {
      wrapper,
    });
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
