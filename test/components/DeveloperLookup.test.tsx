import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DevLookup from "@/components/landing/arcade/DevLookup";
import HeroStage from "@/components/landing/arcade/ScoreAttack";
import { SCORE_EVENT } from "@/components/landing/arcade/types";

const push = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push }) }));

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
    render(<HeroStage heading={<h1>Hi</h1>} links={null} />);
    submit(value);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      "/api/score-preview?user=OctoCat"
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "See score" })).toBeDisabled();
  });

  it.each([
    "https://github.com/octocat/repo",
    "https://example.com/octocat",
    "github.com/octocat/repo",
  ])("rejects %s before requesting a score", (value) => {
    render(<HeroStage heading={<h1>Hi</h1>} links={null} />);
    submit(value);
    expect(fetch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That isn't a valid GitHub username."
    );
  });

  it("swaps the headline for the player's card and back", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          login: "OctoCat",
          name: null,
          member: false,
          tier: "gold",
          level: 12,
          rank: null,
          rankEstimated: false,
          players: 40,
          streak: 3,
          contributions: null,
          prs: null,
          topLanguage: null,
        })
      )
    );
    const celebrate = vi.fn();
    window.addEventListener(SCORE_EVENT, celebrate, { once: true });
    render(<HeroStage heading={<h1>Hi</h1>} links={null} />);
    submit("octocat");

    const card = await screen.findByRole("region", {
      name: "@OctoCat's score",
    });
    expect(card).toHaveTextContent("Locked");
    expect(card).toHaveTextContent("among 40 players");
    expect(card).toHaveTextContent("Is this you?");
    expect(
      screen.getByRole("link", { name: "Sign in to see your rank" })
    ).toHaveAttribute("href", "/claim?login=octocat");
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(celebrate).toHaveBeenCalledOnce();

    fireEvent.click(
      screen.getByRole("button", { name: "Look up someone else" })
    );
    expect(screen.getByRole("search")).toBeInTheDocument();
  });

  it("asks how the visitor compares with an existing member", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          login: "OctoCat",
          name: null,
          member: true,
          tier: "gold",
          level: 12,
          rank: 7,
          rankEstimated: false,
          players: 40,
          streak: 3,
          contributions: null,
          prs: null,
          topLanguage: null,
        })
      )
    );
    render(<HeroStage heading={<h1>Hi</h1>} links={null} />);
    submit("octocat");
    const card = await screen.findByRole("region", {
      name: "@OctoCat's score",
    });
    expect(card).toHaveTextContent("How do you compare?");
    expect(card).not.toHaveTextContent("Is this you?");
    expect(screen.getByRole("link", { name: "Challenge" })).toHaveAttribute(
      "href",
      "/compare?vs=octocat"
    );
  });

  it("doesn't promise a rank that guests can't see", () => {
    render(<DevLookup />);
    expect(
      screen.getByText("No sign-up needed: see their streak, tier and level.")
    ).toBeInTheDocument();
  });
});
