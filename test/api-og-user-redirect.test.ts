import { describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { GET } from "@/app/api/og/user/route";

const get = (query: string) =>
  GET(new NextRequest(`https://devtrack.live/api/og/user?${query}`));

describe("GET /api/og/user", () => {
  it("sends old links to the person's real card, whatever numbers they carry", () => {
    const res = get("username=OctoCat&streak=9999&name=Someone");
    expect(res.status).toBe(308);
    expect(res.headers.get("location")).toBe("/u/octocat/opengraph-image");
    expect(res.headers.get("netlify-vary")).toBe("query=username");
  });

  it.each(["", "username=", "username=//evil.example", "username=../../x"])(
    "sends %j to the site's card, never to another address",
    (query) => {
      expect(get(query).headers.get("location")).toBe("/og/site.png");
    }
  );
});
