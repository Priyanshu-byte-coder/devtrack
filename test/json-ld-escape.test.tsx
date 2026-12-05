import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { JsonLd, serializeJsonLd } from "../src/lib/seo/json-ld";

describe("serializeJsonLd", () => {
  it("escapes < so a bio cannot close the script tag", () => {
    const out = serializeJsonLd({
      description: "hi </script><script>alert(1)</script>",
    });
    expect(out).not.toContain("<");
    // A backslash, then u003c: the JSON escape for "<".
    expect(out).toContain(String.fromCharCode(92) + "u003c/script>");
  });

  it("still parses back to the original value", () => {
    const data = { name: "<b>ada</b>", list: ["a<b"] };
    expect(JSON.parse(serializeJsonLd(data))).toEqual(data);
  });
});

describe("JsonLd", () => {
  it("writes an array as one block per item, each with its own @context", () => {
    const html = renderToStaticMarkup(
      <JsonLd
        data={[
          { "@context": "https://schema.org", "@type": "WebSite" },
          { "@context": "https://schema.org", "@type": "Organization" },
        ]}
      />
    );
    const open = '<script type="application/ld+json">';
    const blocks = html
      .split("</script>")
      .filter(Boolean)
      .map((chunk) => {
        expect(chunk.startsWith(open)).toBe(true);
        return JSON.parse(chunk.slice(open.length));
      });
    expect(blocks).toHaveLength(2);
    for (const block of blocks) {
      expect(Array.isArray(block)).toBe(false);
      expect(block["@context"]).toBe("https://schema.org");
    }
  });
});
