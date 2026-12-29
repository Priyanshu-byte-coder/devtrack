import { describe, it, expect } from "vitest";
import { safeExternalHref, safeHttpUrl } from "../src/lib/safe-url";

describe("safeExternalHref", () => {
  it("allows http and https URLs", () => {
    expect(safeExternalHref("https://github.com/vercel/next.js")).toBe(
      "https://github.com/vercel/next.js"
    );
    expect(safeExternalHref("http://example.com")).toBe("http://example.com");
  });

  it("allows mailto links", () => {
    expect(safeExternalHref("mailto:hello@example.com")).toBe(
      "mailto:hello@example.com"
    );
  });

  it("rejects javascript: URIs", () => {
    expect(safeExternalHref("javascript:alert(1)")).toBeUndefined();
  });

  it("rejects javascript: URIs regardless of casing or padding", () => {
    expect(safeExternalHref("  JavaScript:alert(1)  ")).toBeUndefined();
    expect(safeExternalHref("JAVASCRIPT:alert(1)")).toBeUndefined();
  });

  it("rejects data: and vbscript: URIs", () => {
    expect(
      safeExternalHref("data:text/html,<script>alert(1)</script>")
    ).toBeUndefined();
    expect(safeExternalHref("vbscript:msgbox(1)")).toBeUndefined();
  });

  it("allows relative and protocol-relative URLs", () => {
    expect(safeExternalHref("/dashboard")).toBe("/dashboard");
    expect(safeExternalHref("//cdn.example.com/a.png")).toBe(
      "//cdn.example.com/a.png"
    );
    expect(safeExternalHref("./settings")).toBe("./settings");
    expect(safeExternalHref("../dashboard")).toBe("../dashboard");
    expect(safeExternalHref("#activity")).toBe("#activity");
    expect(safeExternalHref("?tab=prs")).toBe("?tab=prs");
  });

  it("returns undefined for empty, blank and nullish input", () => {
    expect(safeExternalHref("")).toBeUndefined();
    expect(safeExternalHref("   ")).toBeUndefined();
    expect(safeExternalHref(null)).toBeUndefined();
    expect(safeExternalHref(undefined)).toBeUndefined();
  });

  it("returns undefined for strings that are not URLs at all", () => {
    expect(safeExternalHref("not a url")).toBeUndefined();
  });
});

describe("safeHttpUrl", () => {
  it("allows http/https URLs and rejects relative, mailto, or dangerous schemes", () => {
    expect(safeHttpUrl("https://github.com/ada/app")).toBe(
      "https://github.com/ada/app"
    );
    expect(safeHttpUrl("http://example.com")).toBe("http://example.com/");
    expect(safeHttpUrl("https://example.com/?q=<script>")).toBe(
      "https://example.com/?q=%3Cscript%3E"
    );
    expect(safeHttpUrl("/dashboard")).toBeUndefined();
    expect(safeHttpUrl("mailto:ada@example.com")).toBeUndefined();
    expect(safeHttpUrl("javascript:alert(1)")).toBeUndefined();
    expect(safeHttpUrl("data:text/html,<script>1</script>")).toBeUndefined();
    expect(safeHttpUrl("https://example.com/a b")).toBeUndefined();
  });

  it("upgrades bare domains only when allowBareDomain is enabled", () => {
    expect(safeHttpUrl("ada.dev")).toBeUndefined();
    expect(safeHttpUrl("ada.dev", { allowBareDomain: true })).toBe(
      "https://ada.dev/"
    );
    expect(
      safeHttpUrl("javascript:alert(1)", { allowBareDomain: true })
    ).toBeUndefined();
  });
});
