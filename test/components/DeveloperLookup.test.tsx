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
    // Neither lookup should call the network; they only navigate.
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
  ])("hero opens the public profile for %s", (value) => {
    const celebrate = vi.fn();
    window.addEventListener(SCORE_EVENT, celebrate, { once: true });
    render(<HeroStage heading={<h1>Hi</h1>} links={null} />);
    submit(value);
    expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
    expect(fetch).not.toHaveBeenCalled();
    expect(celebrate).toHaveBeenCalledOnce();
    expect(screen.getByRole("status")).toHaveTextContent(
      "Opening @OctoCat's profile"
    );
    // The headline stays; no score card replaces it.
    expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole("region")).not.toBeInTheDocument();
  });

  it.each([
    "https://github.com/octocat/repo",
    "https://example.com/octocat",
    "github.com/octocat/repo",
  ])("hero rejects %s without navigating", (value) => {
    render(<HeroStage heading={<h1>Hi</h1>} links={null} />);
    submit(value);
    expect(fetch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That isn't a valid GitHub username."
    );
    expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
  });

  it("hero recovers from an invalid entry on the next submission", () => {
    render(<HeroStage heading={<h1>Hi</h1>} links={null} />);
    submit("not a user!");
    expect(push).not.toHaveBeenCalled();
    submit("octocat");
    expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid");
  });

  it("doesn't promise a rank that guests can't see", () => {
    render(<DevLookup />);
    expect(
      screen.getByText("No sign-up needed: see their streak, tier and level.")
    ).toBeInTheDocument();
  });
});
