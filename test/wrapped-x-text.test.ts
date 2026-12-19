import { describe, expect, it } from "vitest";
import {
  X_LIMIT,
  X_LINK_LENGTH,
  fitXText,
  xLength,
} from "@/components/wrapped/x-text";
import en from "../messages/en.json";
import es from "../messages/es.json";
import hi from "../messages/hi.json";
import ptBR from "../messages/pt-BR.json";

const budget = X_LIMIT - X_LINK_LENGTH - 1;

/** The X caption as WrappedExperience fills it in. */
function caption(template: string, persona: string, language: string) {
  return template
    .replace("{year}", "2026")
    .replace("{personaLine}", persona ? `${persona}\n` : "")
    .replace("{commits}", "2,510")
    .replace("{streak}", "37")
    .replace("{prs}", "400")
    .replace("{language}", language);
}

describe("fitXText", () => {
  it("counts emoji and CJK as two, Latin and Devanagari as one", () => {
    expect(xLength("abc")).toBe(3);
    expect(xLength("🔥")).toBe(2);
    expect(xLength("漢字")).toBe(4);
    expect(xLength("कोड")).toBe(3);
  });

  it("leaves a caption that fits alone", () => {
    expect(fitXText("Short post")).toBe("Short post");
  });

  it.each([
    ["en", en],
    ["es", es],
    ["hi", hi],
    ["pt-BR", ptBR],
  ])("fits the %s caption beside the link", (_locale, messages) => {
    const text = fitXText(
      caption(
        messages.wrapped.share.xText,
        "🏗️ Silent Architect",
        "Jupyter Notebook"
      )
    );
    expect(xLength(text)).toBeLessThanOrEqual(budget);
    expect(text).toContain("#YearInCode");
  });

  it("drops middle lines first, keeping the opening and the question", () => {
    const text = [
      "My 2026 #YearInCode",
      "",
      ...Array.from({ length: 12 }, (_, i) => `🔥 stat line number ${i}`),
      "",
      "What did your year look like? 👇",
    ].join("\n");
    const fitted = fitXText(text);

    expect(xLength(fitted)).toBeLessThanOrEqual(budget);
    expect(fitted.startsWith("My 2026 #YearInCode")).toBe(true);
    expect(fitted.endsWith("What did your year look like? 👇")).toBe(true);
    expect(fitted).toContain("stat line number 0");
    expect(fitted).not.toContain("stat line number 11");
  });

  it("cuts one very long line with an ellipsis", () => {
    const fitted = fitXText("x".repeat(400));
    expect(xLength(fitted)).toBeLessThanOrEqual(budget);
    expect(fitted.endsWith("…")).toBe(true);
  });
});
