import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DevLookup from "@/components/landing/arcade/DevLookup";
import City from "@/components/city/City";
import type { Building } from "@/components/city/draw";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

const buildings: Building[] = [
  ["Ada", 1, 5],
  ["Linus", 0.6, 3],
];
const note = { title: "2 developers live here.", text: "One building each." };
const city = <City buildings={buildings} estimate label="City" note={note} />;

describe("landing developer lookup", () => {
  beforeEach(() => {
    push.mockClear();
    // Keep the score request pending; this tests input handling, not results.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {}))
    );
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  function submit(value: string) {
    fireEvent.change(screen.getByRole("textbox"), { target: { value } });
    fireEvent.submit(screen.getByRole("search"));
  }

  it.each([
    "  @OctoCat  ",
    "https://github.com/OctoCat/?tab=repositories",
    "github.com/OctoCat",
  ])("opens the internal profile for %s", (value) => {
    render(<DevLookup />);
    submit(value);
    expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
    expect(fetch).not.toHaveBeenCalled();
  });

  it("recovers from an invalid link on the next submission", () => {
    render(<DevLookup />);
    submit("https://github.com/octocat/repo");
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That isn't a valid GitHub username."
    );

    submit("https://github.com/OctoCat");
    expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid");
  });

  it.each([
    "  @OctoCat  ",
    "https://github.com/OctoCat/",
    "www.github.com/OctoCat",
  ])("requests a score using only the username from %s", (value) => {
    render(city);
    submit(value);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      "/api/score-preview?user=OctoCat"
    );
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByRole("button", { name: "Find my building" })
    ).toBeDisabled();
  });

  it.each([
    "https://github.com/octocat/repo",
    "https://example.com/octocat",
    "github.com/octocat/repo",
  ])("rejects %s before requesting a score", (value) => {
    render(city);
    submit(value);
    expect(fetch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(
      screen.getByText("That isn't a valid GitHub username.")
    ).toBeVisible();
  });

  it("finds someone who has a building without a request", () => {
    render(city);
    submit("@linus");
    expect(fetch).not.toHaveBeenCalled();
    expect(screen.getByText("@Linus is 2 of 2.")).toBeVisible();
  });

  it("shows where someone who hasn't joined would rank", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({ login: "OctoCat", rank: 2, players: 3, tier: "gold" })
      )
    );
    render(city);
    submit("octocat");
    expect(
      await screen.findByText("@OctoCat would be about 2 of 3.")
    ).toBeVisible();
    expect(
      screen.getByRole("link", { name: "Open their profile" })
    ).toHaveAttribute("href", "/u/octocat");
  });

  it("opens the profile when the board can't estimate a rank", () => {
    render(<City buildings={buildings} label="City" note={note} />);
    submit("octocat");
    expect(fetch).not.toHaveBeenCalled();
    expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
  });
});
