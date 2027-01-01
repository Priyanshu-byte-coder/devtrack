import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: unknown) => fn }));
vi.mock("@/components/nd/PropStage", () => ({ default: () => null }));

import KeyboardStage from "@/components/top/KeyboardStage";
import { LanguageWall } from "@/components/top/Walls";
import { TOP_COUNTRIES, TOP_LANGUAGES } from "@/lib/top-developers";

describe("a wall that fills the screen", () => {
  it.each([
    ["--two", 2],
    ["--four", 4],
  ])("has rows of the same width with %s", (share, perRow) => {
    const { container } = render(
      <LanguageWall fill languages={TOP_LANGUAGES} />
    );
    const widths = [...container.querySelectorAll("li")].map((li) =>
      Number(li.style.getPropertyValue(share))
    );
    expect(widths).toHaveLength(TOP_LANGUAGES.length);
    for (let i = 0; i < widths.length; i += perRow)
      expect(
        widths.slice(i, i + perRow).reduce((sum, width) => sum + width, 0)
      ).toBe(60);
    // JavaScript needs more room than Java.
    if (perRow === 4) expect(widths[0]).toBeGreaterThan(widths[3]);
  });
});

describe("the board on the hub", () => {
  it("has a link for every key, which nobody else meets", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const { container, queryAllByRole } = render(
      <KeyboardStage
        languages={[...TOP_LANGUAGES]}
        countries={[...TOP_COUNTRIES]}
      />
    );
    const links = [...container.querySelectorAll("a")].map((a) =>
      a.getAttribute("href")
    );
    expect(links).toContain("/top/rust");
    expect(links).toContain("/top/country/india");
    expect(links).toHaveLength(TOP_LANGUAGES.length + TOP_COUNTRIES.length);
    expect(queryAllByRole("link")).toHaveLength(0);
  });
});
