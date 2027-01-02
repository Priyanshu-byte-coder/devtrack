import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import PrivacyPolicyPage from "@/app/privacy-policy/page";

const html = () => renderToStaticMarkup(<PrivacyPolicyPage />);

/**
 * Returns the markup of the section whose <h2> is `title`, i.e. from that heading
 * up to the next one. Asserting inside the slice keeps "names Groq" from
 * passing on a mention somewhere else on the page.
 */
function section(markup: string, title: string): string {
  const start = markup.indexOf(`<h2>${title}<`);
  if (start === -1) return "";
  const next = markup.indexOf("<h2", start + 1);
  return next === -1 ? markup.slice(start) : markup.slice(start, next);
}

describe("Privacy policy — AI provider disclosure", () => {
  it("has an AI Features section", () => {
    expect(section(html(), "AI Features")).not.toBe("");
  });

  it("names Groq and Anthropic as the AI providers", () => {
    const ai = section(html(), "AI Features");
    expect(ai).toContain("Groq");
    expect(ai).toContain("Anthropic");
  });

  it("points from Third-Party Services to the AI providers", () => {
    const thirdParty = section(html(), "Third-Party Services");
    expect(thirdParty).toContain("Groq");
    expect(thirdParty).toContain("Anthropic");
  });
});

describe("Privacy policy — how people find and use DevTrack", () => {
  it("names the cookie, how long it lasts and how to avoid it", () => {
    const text = section(html(), "How You Found DevTrack");
    for (const fact of [
      "dt_src",
      "30 days",
      "Global Privacy Control",
      "European time zone",
    ])
      expect(text).toContain(fact);
  });

  it("says how long active days are kept", () => {
    expect(section(html(), "Days You Use DevTrack")).toContain("400 days");
  });

  it("says the moderation record outlives the account", () => {
    expect(section(html(), "Leaderboard Moderation")).toContain(
      "These records stay after the account is deleted"
    );
  });
});
