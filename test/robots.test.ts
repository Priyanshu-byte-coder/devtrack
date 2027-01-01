import { describe, expect, it } from "vitest";
import robots from "@/app/robots";

const rules = () => [robots().rules].flat();

describe("robots.txt", () => {
  it("blocks SEO-tool crawlers but keeps search engines and AI search", () => {
    const blocked = rules().find((r) => r.disallow === "/");
    const agents = [blocked?.userAgent].flat();
    expect(agents).toEqual(
      expect.arrayContaining(["AhrefsBot", "SemrushBot", "MJ12bot"])
    );
    for (const kept of [
      "Googlebot",
      "Bingbot",
      "GPTBot",
      "OAI-SearchBot",
      "PerplexityBot",
      "ClaudeBot",
    ])
      expect(agents).not.toContain(kept);
    const everyone = rules().find((r) => r.userAgent === "*");
    expect(everyone?.allow).toEqual(["/", "/api/badge/card/"]);
  });

  it("names the AI search crawlers and keeps them out of private pages", () => {
    const everyone = rules().find((r) => r.userAgent === "*");
    const ai = rules().find((r) =>
      [r.userAgent].flat().includes("OAI-SearchBot")
    );
    expect([ai?.userAgent].flat()).toEqual(
      expect.arrayContaining([
        "GPTBot",
        "ChatGPT-User",
        "ClaudeBot",
        "PerplexityBot",
        "Google-Extended",
      ])
    );
    expect(ai?.allow).toEqual(everyone?.allow);
    // A crawler follows only its own group, so it must repeat every rule.
    expect(ai?.disallow).toEqual(everyone?.disallow);
  });

  it("covers the bare /dashboard URL, not only its subpages", () => {
    const everyone = rules().find((r) => r.userAgent === "*");
    expect([everyone?.disallow].flat()).toContain("/dashboard");
  });

  it("points crawlers at the sitemap", () => {
    const base = process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live";
    expect(robots().sitemap).toBe(`${base}/sitemap.xml`);
  });
});
