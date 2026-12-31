import { describe, expect, it } from "vitest";
import { GET } from "@/app/api/wrapped/og/route";

describe("GET /api/wrapped/og", () => {
  it("sends old Year in Code links to the live card", () => {
    const res = GET();
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("/wrapped/opengraph-image");
    // Netlify keys its cache on the path alone otherwise, and served one
    // user's card to everyone (2026-12-13).
    // The redirect is the same for any query.
    expect(res.headers.get("netlify-vary")).toBeNull();
  });
});
