import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";
import { GET } from "@/app/u/[username]/feed.xml/route";

vi.mock("@/lib/supabase", () => ({
  supabaseAdmin: {
    from: () => ({
      select: () => ({
        eq: () => ({
          single: async () => ({ data: { is_public: true } }),
        }),
      }),
    }),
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
