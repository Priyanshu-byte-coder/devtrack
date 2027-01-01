import { describe, expect, it } from "vitest";
import {
  BADGE_HEIGHT,
  BG,
  bar,
  cells,
  escapeXml,
  frame,
  gem,
  messageBadge,
  sheen,
  text,
  wrap,
} from "@/lib/gamification/pixel-badge";

describe("pixel badge exports", () => {
  it("stays 64px tall on the site's near-black", () => {
    expect(BADGE_HEIGHT).toBe(64);
    expect(BG).toBe("#020204");
  });

  it("escapes all XML-sensitive characters and leaves plain text alone", () => {
    expect(escapeXml(`<tag a="b">Tom & Jerry's`)).toBe(
      "&#60;tag a=&#34;b&#34;&#62;Tom &#38; Jerry&#39;s"
    );
    expect(escapeXml("plain text")).toBe("plain text");
  });

  it("draws gem body and highlights, with optional finite sparkle", () => {
    const still = gem(10, 20, 2, "red", "white", false);
    expect(still).toContain('fill="red"');
    expect(still).toContain('fill="white"');
    expect(still).toContain("M10 26h2v2h-2z");
    expect(still).not.toContain("<animate");

    const sparkling = gem(0, 0, 1, "blue", "silver", true);
    expect(sparkling).toContain('attributeName="opacity"');
    expect(sparkling).toContain('repeatCount="3"');
  });

  it("draws text as shapes inside a lit outline with stepped corners", () => {
    expect(text("A", 3, 9, 2, "white")).toMatch(/^<path d="M/);
    const panel = frame(100, 64, "#ff0000");
    // Starts 6px in, so the corner itself is left empty on any README colour.
    expect(panel).toMatch(/^<path d="M6 0h88v3h3v3h3v52/);
    expect(panel).toContain('fill="#ff0000"');
    expect(panel).toContain(`fill="${BG}"`);
  });

  it("ends every animation on the finished picture", () => {
    const row = cells([true, false, true], 0, 0, 8, 2, "#ff0000");
    expect(row.match(/fill="#ff0000"><animate/g)).toHaveLength(2);
    expect(row.match(/values="0;0;1"/g)).toHaveLength(2);
    expect(bar(0, 0, 100, 3, 0.4, "#ff0000")).toContain(
      'width="40" height="3" fill="#ff0000"'
    );
    expect(bar(0, 0, 100, 3, 7, "#ff0000")).not.toContain('width="700"');
    expect(bar(0, 0, 100, 3, -1, "#ff0000")).toContain('to="2"');
  });

  it("says what is wrong in the same frame as every other badge", () => {
    const svg = messageBadge({
      message: "USER NOT FOUND",
      title: "DevTrack: user not found",
    });
    expect(svg).toMatch(/^<svg [^>]*height="64"/);
    expect(svg).toContain("<title>DevTrack: user not found</title>");
    expect(svg).toContain(`fill="${BG}"`);
    expect(svg).not.toMatch(/<text|href|<image/);
  });

  it("creates a clipped sheen and safely wraps the SVG title", () => {
    expect(sheen(100, 64)).toContain('<g clip-path="url(#panel)">');
    expect(sheen(100, 64)).toContain('repeatCount="2"');
    const svg = wrap(100, 64, 'A <badge> & "title"', "<circle />");
    expect(svg).toContain(
      'aria-label="A &#60;badge&#62; &#38; &#34;title&#34;"'
    );
    expect(svg).toContain(
      "<title>A &#60;badge&#62; &#38; &#34;title&#34;</title>"
    );
    expect(svg).toContain("<circle />");
    expect(svg).toContain('viewBox="0 0 100 64"');
  });
});
