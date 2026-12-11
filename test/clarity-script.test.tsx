import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

// next/script renders nothing on the server outside Next; expose its props.
vi.mock("next/script", () => ({
  default: ({ id, children }: { id: string; children: string }) => (
    <script id={id} data-src={children} />
  ),
}));

import ClarityScript, {
  resolveClarityProject,
} from "@/components/analytics/ClarityScript";

describe("ClarityScript", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("renders nothing outside production", () => {
    vi.stubEnv("VERCEL_ENV", "preview");
    vi.stubEnv("DEPLOY_ENV", "");
    expect(renderToStaticMarkup(<ClarityScript />)).toBe("");
  });

  it("loads on the Netlify production site (DEPLOY_ENV)", () => {
    vi.stubEnv("VERCEL_ENV", "");
    vi.stubEnv("DEPLOY_ENV", "production");
    expect(renderToStaticMarkup(<ClarityScript />)).toContain("ms-clarity-tag");
  });

  it("only reports from devtrack.live and never shadows window.clarity", () => {
    vi.stubEnv("VERCEL_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_CLARITY_PROJECT_ID", "");
    const html = renderToStaticMarkup(<ClarityScript nonce="n" />);
    expect(html).toContain("l.location.hostname !== &quot;devtrack.live&quot;");
    expect(html).toContain("&quot;z873vus4yx&quot;");
    // An element with id="clarity" would become window.clarity and break the queue.
    expect(html).not.toMatch(/id="clarity"/);
  });

  it("uses a self-hoster's own project without the devtrack.live guard", () => {
    vi.stubEnv("DEPLOY_ENV", "production");
    vi.stubEnv("NEXT_PUBLIC_CLARITY_PROJECT_ID", " MyProj1234 ");
    const html = renderToStaticMarkup(<ClarityScript />);
    expect(html).toContain("&quot;myproj1234&quot;");
    expect(html).not.toContain("z873vus4yx");
    expect(html).not.toContain("location.hostname");
  });
});

describe("resolveClarityProject", () => {
  it("falls back to devtrack.live's guarded project for a missing or malformed id", () => {
    const fallback = { id: "z873vus4yx", onlyOnHost: "devtrack.live" };
    expect(resolveClarityProject(undefined)).toEqual(fallback);
    expect(resolveClarityProject("")).toEqual(fallback);
    // Anything that isn't a plain id could break out of the inline script.
    expect(resolveClarityProject('abc"); alert(1); ("')).toEqual(fallback);
    expect(resolveClarityProject("abc")).toEqual(fallback);
  });

  it("accepts a configured project id", () => {
    expect(resolveClarityProject("abc123xyz")).toEqual({
      id: "abc123xyz",
      onlyOnHost: null,
    });
  });
});
