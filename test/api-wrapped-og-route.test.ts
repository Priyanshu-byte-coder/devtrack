import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import type { ReactElement, ReactNode } from "react";

const rendered = vi.hoisted(() => ({
  tree: null as unknown,
  init: null as { headers?: Record<string, string> } | null,
}));

vi.mock("next/og", () => ({
  ImageResponse: class {
    constructor(element: unknown, init: { headers?: Record<string, string> }) {
      rendered.tree = element;
      rendered.init = init;
    }
  },
}));

import { GET } from "@/app/api/wrapped/og/route";

/** Every `label → value` pair drawn on the card. */
function stats(node: ReactNode): Record<string, string> {
  const found: Record<string, string> = {};
  const visit = (child: ReactNode) => {
    if (Array.isArray(child)) {
      child.forEach(visit);
      return;
    }
    if (!child || typeof child !== "object" || !("props" in child)) return;
    const props = (child as ReactElement<Record<string, unknown>>).props;
    if (typeof props.label === "string" && typeof props.value === "string") {
      found[props.label] = props.value;
    }
    visit(props.children as ReactNode);
  };
  visit(node);
  return found;
}

function render(query: string) {
  GET(new NextRequest(`https://devtrack.live/api/wrapped/og?${query}`));
  return stats(rendered.tree as ReactNode);
}

describe("GET /api/wrapped/og", () => {
  beforeEach(() => {
    rendered.tree = null;
  });

  it("shows every stat it is given", () => {
    expect(
      render("username=octocat&commits=1200&streak=14&prs=37&days=210")
    ).toMatchObject({
      COMMITS: "1,200",
      "BEST STREAK": "14D",
      "PRS MERGED": "37",
      "ACTIVE DAYS": "210",
    });
  });

  it("leaves out PRs and active days when the link doesn't carry them", () => {
    // Share links made before the arcade card only had commits and streak.
    const shown = render("username=octocat&year=2025&commits=1200&streak=14");

    expect(shown).not.toHaveProperty("PRS MERGED");
    expect(shown).not.toHaveProperty("ACTIVE DAYS");
    expect(shown.COMMITS).toBe("1,200");
  });

  it("leaves out a stat whose value is blank", () => {
    const shown = render("username=octocat&commits=5&streak=2&prs=&days=%20");

    expect(shown).not.toHaveProperty("PRS MERGED");
    expect(shown).not.toHaveProperty("ACTIVE DAYS");
  });

  it("still shows a real zero", () => {
    const shown = render("username=octocat&commits=5&streak=2&prs=0&days=0");

    expect(shown["PRS MERGED"]).toBe("0");
    expect(shown["ACTIVE DAYS"]).toBe("0");
  });

  it("falls back to 0 for missing commits and streak", () => {
    const shown = render("username=octocat");

    expect(shown.COMMITS).toBe("0");
    expect(shown["BEST STREAK"]).toBe("0D");
  });

  it("asks the CDN to keep one card per query string", () => {
    GET(
      new NextRequest(
        "https://devtrack.live/api/wrapped/og?username=octocat&year=2026&commits=5"
      )
    );
    // Netlify keys its cache on the path alone otherwise, and served one
    // user's card to everyone (2026-12-13).
    expect(rendered.init?.headers?.["Netlify-Vary"]).toBe("query");
  });
});
