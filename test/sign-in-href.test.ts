import { describe, expect, it } from "vitest";
import { signInHref, signInReturnPath } from "@/lib/sign-in-href";

const HOME = "/auth/signin?callbackUrl=%2Fdashboard";
const callbackOf = (href: string) =>
  new URL(href, "https://devtrack.live").searchParams.get("callbackUrl");

describe("signInHref", () => {
  it("brings people back to the page, its filters and its section", () => {
    for (const path of [
      "/leaderboard?tab=streak&city=Pune&region=Maharashtra",
      "/compare/ann-vs-bob#rounds-heading",
      "/dashboard/settings#settings-leaderboard",
    ]) {
      expect(callbackOf(signInHref(path))).toBe(path);
    }
  });

  it("can name an error, without losing the way back", () => {
    expect(signInHref("/wrapped?year=2026", { error: "RateLimit" })).toBe(
      "/auth/signin?error=RateLimit&callbackUrl=%2Fwrapped%3Fyear%3D2026"
    );
  });

  it.each([
    null,
    undefined,
    "",
    "https://evil.example/x",
    "//evil.example",
    "///evil.example",
    "/\\evil.example",
    "\\\\evil.example",
    "/\t/evil.example",
    "/x/..//evil.example",
    "/.//evil.example",
    "https://devtrack.live@evil.example",
    "https://devtrack.live.evil.example",
    "javascript:alert(1)",
    "data:text/html,hi",
    "/api/auth/signout",
    "/auth/signin?callbackUrl=/auth/signin",
  ])("falls back to the dashboard for %j", (value) => {
    expect(signInHref(value)).toBe(HOME);
    expect(signInHref(value, { origin: "https://devtrack.live" })).toBe(HOME);
  });

  it("can't be given extra parameters by the path", () => {
    const href = signInHref("/top&error=x#&callbackUrl=//evil.example");
    const params = new URL(href, "https://devtrack.live").searchParams;
    expect(params.getAll("callbackUrl")).toHaveLength(1);
    expect(params.get("error")).toBeNull();
  });

  it("takes NextAuth's absolute URLs only from this site", () => {
    const origin = "https://devtrack.live";
    expect(
      callbackOf(signInHref("https://devtrack.live/claim?login=a", { origin }))
    ).toBe("/claim?login=a");
    expect(signInHref("http://devtrack.live/claim", { origin })).toBe(HOME);
  });
});

describe("signInReturnPath", () => {
  it.each([
    ["/", "/dashboard"],
    ["/login-required", "/dashboard"],
    ["/u/octocat", "/claim"],
    ["/leaderboard", "/leaderboard"],
    ["/top/country/india", "/top/country/india"],
  ])("from %s to %s", (from, to) => {
    expect(signInReturnPath(from)).toBe(to);
  });
});
