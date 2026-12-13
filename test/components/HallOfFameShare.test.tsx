import React from "react";
import "@testing-library/jest-dom/vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import HallOfFameShare from "@/components/profile/HallOfFameShare";

vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));

const snippet = (label: string) =>
  screen
    .getByRole("button", { name: `Copy ${label} snippet` })
    .closest("div")!
    .parentElement!.querySelector("pre")!.textContent!;

describe("HallOfFameShare", () => {
  beforeEach(() => {
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText: vi.fn().mockResolvedValue(undefined) },
      configurable: true,
    });
  });
  afterEach(cleanup);

  it("starts on the arcade card with the shortest URL", () => {
    render(<HallOfFameShare login="Octo-Dev" />);
    const md = snippet("Markdown");
    expect(md).toContain("/api/badge/hall-of-fame?user=Octo-Dev)");
    expect(md).toContain("/u/octo-dev?utm_source=github");
    expect(screen.getByRole("img")).toHaveAttribute(
      "src",
      "/api/badge/hall-of-fame?user=Octo-Dev"
    );
  });

  it("adds the theme to the URL when another arcade theme is picked", () => {
    render(<HallOfFameShare login="octo" />);
    fireEvent.click(screen.getByRole("radio", { name: "Synthwave" }));
    expect(snippet("Markdown")).toContain("?user=octo&theme=synthwave)");
  });

  it("switches to the classic card with light and dark themes only", () => {
    render(<HallOfFameShare login="octo" />);
    fireEvent.click(screen.getByRole("radio", { name: "Classic" }));

    const themes = screen.getByRole("radiogroup", { name: "Card theme" });
    expect(
      [...themes.querySelectorAll("button")].map((b) => b.textContent)
    ).toEqual(["Dark", "Light"]);
    expect(screen.getByRole("radio", { name: "Dark" })).toHaveAttribute(
      "aria-checked",
      "true"
    );
    expect(snippet("Markdown")).toContain("?user=octo&style=classic)");

    fireEvent.click(screen.getByRole("radio", { name: "Light" }));
    expect(snippet("Markdown")).toContain(
      "?user=octo&style=classic&theme=light)"
    );
  });

  it("gives a <picture> snippet that follows GitHub light and dark mode", () => {
    render(<HallOfFameShare login="octo" />);
    expect(snippet("HTML")).toMatch(
      /prefers-color-scheme: dark\)" srcset="[^"]*\?user=octo">/
    );
    expect(snippet("HTML")).toMatch(/<img [^>]*\?user=octo&theme=daylight">/);

    fireEvent.click(screen.getByRole("radio", { name: "Classic" }));
    expect(snippet("HTML")).toMatch(/srcset="[^"]*\?user=octo&style=classic">/);
    expect(snippet("HTML")).toMatch(
      /<img [^>]*\?user=octo&style=classic&theme=light">/
    );
  });

  it("copies the snippet", async () => {
    render(<HallOfFameShare login="octo" />);
    fireEvent.click(
      screen.getByRole("button", { name: "Copy Markdown snippet" })
    );
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(
      snippet("Markdown")
    );
    expect(await screen.findByText("Copied")).toBeInTheDocument();
  });
});
