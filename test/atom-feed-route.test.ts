import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/u/[username]/feed.xml/route";

// Mimics Postgres on a text column: `eq` is case-sensitive, `ilike` is not and
// treats `%` and `_` as wildcards unless they are escaped with a backslash.
const users = vi.hoisted(() => [
  { github_login: "octocat", is_public: true },
  { github_login: "Octo-Cat", is_public: true },
  { github_login: "Hidden-User", is_public: false },
]);

function likeToRegExp(pattern: string): RegExp {
  const literal = (char: string) => char.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  let source = "";
  for (let i = 0; i < pattern.length; i++) {
    const char = pattern[i];
    if (char === "\\" && i + 1 < pattern.length)
      source += literal(pattern[++i]);
    else if (char === "%") source += ".*";
    else if (char === "_") source += ".";
    else source += literal(char);
  }
  return new RegExp(`^${source}$`, "i");
}

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => {
      let matches = (_login: string) => true;
      const query = {
        select: () => query,
        eq: (_column: string, value: string) => {
          matches = (login) => login === value;
          return query;
        },
        ilike: (_column: string, pattern: string) => {
          const expression = likeToRegExp(pattern);
          matches = (login) => expression.test(login);
          return query;
        },
        // Like PostgREST: exactly one row gives data, anything else gives none.
        single: async () => {
          const rows = users.filter((user) => matches(user.github_login));
          return rows.length === 1
            ? { data: rows[0], error: null }
            : { data: null, error: { code: "PGRST116" } };
        },
      };
      return query;
    },
  },
}));

afterEach(() => {
  vi.unstubAllGlobals();
});

async function readEntries(ids: string[]) {
  const events = ids.map((id) => ({
    id,
    type: "PushEvent",
    created_at: "2026-12-01T12:00:00Z",
    repo: { name: "octocat/demo" },
    payload: { ref: "refs/heads/main" },
  }));
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => Response.json(events))
  );

  const response = await GET(
    new NextRequest("https://devtrack.live/u/octocat/feed.xml"),
    { params: Promise.resolve({ username: "octocat" }) }
  );
  expect(response.status).toBe(200);
  const xml = new DOMParser().parseFromString(
    await response.text(),
    "application/xml"
  );
  expect(xml.querySelector("parsererror")).toBeNull();
  return Array.from(xml.querySelectorAll("entry"), (entry) => ({
    id: entry.querySelector("id")?.textContent,
    link: entry.querySelector("link")?.getAttribute("href"),
  }));
}

it("gives 20 events in one repo distinct Atom IDs while preserving their links", async () => {
  const entries = await readEntries(
    Array.from({ length: 20 }, (_, i) => String(i + 1))
  );
  expect(entries).toHaveLength(20);
  expect(new Set(entries.map((entry) => entry.id)).size).toBe(20);
  for (const entry of entries) {
    expect(entry.link).toBe("https://github.com/octocat/demo");
  }
});

it("keeps the same event ID when a newer event moves it down the feed", async () => {
  const [original] = await readEntries(["101"]);
  const [latest, previous] = await readEntries(["102", "101"]);
  expect(previous.id).toBe(original.id);
  expect(latest.id).not.toBe(original.id);
});

describe("finding the profile by login", () => {
  async function feedStatus(username: string) {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => Response.json([]))
    );
    const response = await GET(
      new NextRequest(`https://devtrack.live/u/${username}/feed.xml`),
      { params: Promise.resolve({ username }) }
    );
    return response.status;
  }

  it("serves the feed at the login's exact casing", async () => {
    expect(await feedStatus("Octo-Cat")).toBe(200);
  });

  it.each(["octo-cat", "OCTO-CAT", "oCTO-cAT"])(
    "serves the feed for a mixed-case login requested as %s",
    async (username) => {
      expect(await feedStatus(username)).toBe(200);
    }
  );

  it("gives the same feed id whichever casing was requested", async () => {
    async function feedId(username: string) {
      vi.stubGlobal(
        "fetch",
        vi.fn(async () => Response.json([]))
      );
      const response = await GET(
        new NextRequest(`https://devtrack.live/u/${username}/feed.xml`),
        { params: Promise.resolve({ username }) }
      );
      const xml = new DOMParser().parseFromString(
        await response.text(),
        "application/xml"
      );
      return xml.querySelector("feed > id")?.textContent;
    }

    const exact = await feedId("Octo-Cat");
    expect(exact).toMatch(/\/u\/Octo-Cat\/feed\.xml$/);
    expect(await feedId("octo-cat")).toBe(exact);
  });

  it("returns 404 for a login that does not exist", async () => {
    expect(await feedStatus("nobody")).toBe(404);
  });

  it.each(["Hidden-User", "hidden-user"])(
    "returns 404 for a private profile requested as %s",
    async (username) => {
      expect(await feedStatus(username)).toBe(404);
    }
  );

  it.each(["octoc%", "Octo-%", "octo_at", "_ctocat"])(
    "treats %s as a literal login, not a pattern",
    async (username) => {
      expect(await feedStatus(username)).toBe(404);
    }
  );
});
