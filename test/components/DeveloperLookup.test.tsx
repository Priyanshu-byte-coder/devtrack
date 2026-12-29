import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import DevLookup from "@/components/landing/arcade/DevLookup";
import HeroStage from "@/components/landing/night/HeroStage";
import Lookup from "@/components/landing/night/Lookup";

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

  // The header keeps the original form; the landing page has its own.
  describe.each([
    ["header", DevLookup],
    ["landing", Lookup],
  ])("%s lookup", (_where, Form) => {
    it.each([
      "  @OctoCat  ",
      "https://github.com/OctoCat/?tab=repositories",
      "github.com/OctoCat",
    ])("opens the internal profile for %s", (value) => {
      render(<Form />);
      submit(value);
      expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
      expect(fetch).not.toHaveBeenCalled();
    });

    it("recovers from an invalid link on the next submission", () => {
      render(<Form />);
      submit("https://github.com/octocat/repo");
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByRole("textbox")).toHaveAttribute(
        "aria-invalid",
        "true"
      );
      expect(screen.getByRole("alert")).toHaveTextContent(
        "That isn't a valid GitHub username."
      );

      submit("https://github.com/OctoCat");
      expect(push).toHaveBeenCalledExactlyOnceWith("/u/octocat");
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(screen.getByRole("textbox")).not.toHaveAttribute("aria-invalid");
    });
  });

  it.each([
    "  @OctoCat  ",
    "https://github.com/OctoCat/",
    "www.github.com/OctoCat",
  ])("requests a score using only the username from %s", (value) => {
    render(<HeroStage intro={<p>Intro</p>} />);
    submit(value);
    expect(fetch).toHaveBeenCalledExactlyOnceWith(
      "/api/score-preview?user=OctoCat"
    );
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "See rank" })).toBeDisabled();
  });

  it.each([
    "https://github.com/octocat/repo",
    "https://example.com/octocat",
    "github.com/octocat/repo",
  ])("rejects %s before requesting a score", (value) => {
    render(<HeroStage intro={<p>Intro</p>} />);
    submit(value);
    expect(fetch).not.toHaveBeenCalled();
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "That isn't a valid GitHub username."
    );
  });
});
