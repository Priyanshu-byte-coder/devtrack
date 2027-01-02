import { describe, expect, it } from "vitest";
import {
  canonicalRedirectUrl,
  isCanonicalHost,
  lowercaseProfilePath,
} from "@/lib/canonical-host";

describe("canonicalRedirectUrl", () => {
  it("sends production vercel.app aliases to the canonical domain", () => {
    expect(
      canonicalRedirectUrl(
        "devtrack-silk-kappa.vercel.app",
        "/u/octocat?tab=stats",
        true
      )
    ).toBe("https://devtrack.live/u/octocat?tab=stats");
  });

  it("leaves preview deployments and the canonical host alone", () => {
    expect(
      canonicalRedirectUrl("devtrack-git-feature.vercel.app", "/", false)
    ).toBeNull();
    expect(canonicalRedirectUrl("devtrack.live", "/", true)).toBeNull();
    expect(canonicalRedirectUrl("localhost:3000", "/", false)).toBeNull();
  });

  it("sends production netlify.app addresses to the canonical domain", () => {
    expect(
      canonicalRedirectUrl("devtrack-984.netlify.app", "/leaderboard", true)
    ).toBe("https://devtrack.live/leaderboard");
    expect(
      canonicalRedirectUrl(
        "6939a1b2c3d4e5f6a7b8c9d0--devtrack-984.netlify.app",
        "/",
        true
      )
    ).toBe("https://devtrack.live/");
    expect(
      canonicalRedirectUrl("devtrack-984.netlify.app", "/", false)
    ).toBeNull();
  });

  it("only touches host addresses, not other custom domains", () => {
    expect(canonicalRedirectUrl("www.devtrack.live", "/", true)).toBeNull();
  });

  it("never redirects API routes, so scheduled jobs reach the handler", () => {
    for (const path of [
      "/api/cron/gamification",
      "/api/cron/goals-sync?x=1",
      "/api/notifications/weekly",
      "/api",
    ])
      expect(
        canonicalRedirectUrl("devtrack-abc.vercel.app", path, true)
      ).toBeNull();
    // Pages on the same alias still go to the canonical domain.
    expect(
      canonicalRedirectUrl("devtrack-abc.vercel.app", "/apis", true)
    ).not.toBeNull();
  });
});

describe("isCanonicalHost", () => {
  it("knows production's own address from every other one", () => {
    expect(isCanonicalHost("devtrack.live", true)).toBe(true);
    expect(isCanonicalHost("DevTrack.live", true)).toBe(true);
    for (const host of [
      "6939a1b2--devtrack-984.netlify.app",
      "www.devtrack.live",
      "devtrack.live.evil.example",
      "",
      null,
    ])
      expect(isCanonicalHost(host, true), String(host)).toBe(false);
  });

  it("doesn't matter outside production", () => {
    expect(isCanonicalHost("localhost:3000", false)).toBe(true);
  });
});

describe("lowercaseProfilePath", () => {
  it("lowercases the login of a profile path", () => {
    expect(lowercaseProfilePath("/u/Neal006")).toBe("/u/neal006");
    expect(lowercaseProfilePath("/u/Neal006/goals/42")).toBe(
      "/u/neal006/goals/42"
    );
  });

  it("leaves canonical and non-profile paths alone", () => {
    expect(lowercaseProfilePath("/u/neal006")).toBeNull();
    expect(lowercaseProfilePath("/u/neal006/goals/AbC")).toBeNull();
    expect(lowercaseProfilePath("/leaderboard")).toBeNull();
    expect(lowercaseProfilePath("/U/Neal006")).toBeNull();
  });
});
