import { describe, expect, it } from "vitest";
import {
  aiLanguageInstruction,
  aiMaxTokensFor,
  getAiLocaleFromRequest,
} from "@/lib/ai-language";
import { localeCookieName, locales } from "@/i18n/config";

function requestWith(headers: Record<string, string>) {
  return new Request("http://localhost/api/ai-insights", { headers });
}

describe("getAiLocaleFromRequest", () => {
  it("defaults to English without a cookie or Accept-Language", () => {
    expect(getAiLocaleFromRequest(requestWith({}))).toBe("en");
  });

  it("uses the locale cookie the UI language switcher sets", () => {
    const request = requestWith({
      cookie: `next-auth.session-token=tok; ${localeCookieName}=hi`,
    });
    expect(getAiLocaleFromRequest(request)).toBe("hi");
  });

  it("prefers the cookie over Accept-Language", () => {
    const request = requestWith({
      cookie: `${localeCookieName}=es`,
      "accept-language": "hi-IN,hi;q=0.9",
    });
    expect(getAiLocaleFromRequest(request)).toBe("es");
  });

  it("falls back to Accept-Language when the cookie is missing or unsupported", () => {
    expect(
      getAiLocaleFromRequest(
        requestWith({ "accept-language": "es-MX,es;q=0.9" })
      )
    ).toBe("es");
    expect(
      getAiLocaleFromRequest(
        requestWith({
          cookie: `${localeCookieName}=xx`,
          "accept-language": "hi",
        })
      )
    ).toBe("hi");
  });

  it("does not match a cookie whose name only ends with the locale cookie name", () => {
    const request = requestWith({ cookie: `not-${localeCookieName}=hi` });
    expect(getAiLocaleFromRequest(request)).toBe("en");
  });

  it("tolerates malformed percent-encoding in the cookie", () => {
    const request = requestWith({ cookie: `${localeCookieName}=%E0%A4` });
    expect(getAiLocaleFromRequest(request)).toBe("en");
  });
});

describe("aiLanguageInstruction", () => {
  it("adds nothing for English, so existing prompts are unchanged", () => {
    expect(aiLanguageInstruction("en")).toBe("");
  });

  it("names the language in English and in its own script", () => {
    expect(aiLanguageInstruction("hi")).toContain("Hindi (हिन्दी)");
    expect(aiLanguageInstruction("es")).toContain("Spanish (Español)");
  });

  it("asks the model to keep repository names and numbers as given", () => {
    expect(aiLanguageInstruction("hi")).toMatch(
      /repository names, numbers and technical terms/
    );
  });

  it("produces an instruction for every supported locale except English", () => {
    for (const locale of locales) {
      if (locale === "en") continue;
      expect(aiLanguageInstruction(locale)).toMatch(
        /^Write your entire reply in /
      );
    }
  });
});

describe("aiMaxTokensFor", () => {
  it("keeps the English budget for English", () => {
    expect(aiMaxTokensFor("en", 150)).toBe(150);
  });

  it("gives other languages a larger budget, rounded up to whole tokens", () => {
    expect(aiMaxTokensFor("es", 150)).toBe(225);
    expect(aiMaxTokensFor("hi", 150)).toBe(450);
    expect(aiMaxTokensFor("es", 101)).toBe(152);
  });
  it("sizes Brazilian Portuguese like Spanish, not like Hindi", () => {
    expect(aiMaxTokensFor("pt-BR", 150)).toBe(225);
    expect(aiMaxTokensFor("pt-BR", 150)).toBeLessThan(
      aiMaxTokensFor("hi", 150)
    );
  });

  it("gives every supported locale a budget at least as large as English", () => {
    for (const locale of locales) {
      expect(aiMaxTokensFor(locale, 150)).toBeGreaterThanOrEqual(150);
    }
  });
});


it("falls back to English when the browser rejects its only supported locale", () => {
  expect(
    getAiLocaleFromRequest(requestWith({ "accept-language": "fr, hi;q=0" }))
  ).toBe("en");
});
