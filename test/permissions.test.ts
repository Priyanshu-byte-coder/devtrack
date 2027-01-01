import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PERMISSIONS,
  PERMISSIONS_TEXT,
  READ_ONLY_NOTE,
} from "@/content/permissions";
import { FAQ } from "@/content/faq";
import en from "../messages/en.json";

const SRC = join(__dirname, "../src");
const sources = readdirSync(SRC, { recursive: true, encoding: "utf8" })
  .filter((path) => /\.tsx?$/.test(path))
  .map((path) => [path, readFileSync(join(SRC, path), "utf8")] as const);

describe("what we say about GitHub permissions", () => {
  it("explains every scope we ask for, and no other", () => {
    const auth = readFileSync(join(SRC, "lib/auth.ts"), "utf8");
    const scopes = /scope: "([^"]+)"/.exec(auth)![1].split(" ");
    expect(PERMISSIONS.map((p) => p.scope).sort()).toEqual(scopes.sort());
  });

  it("says the same on the sign-in page and in the FAQ", () => {
    for (const { id, name, use } of PERMISSIONS)
      expect(en.auth.permissions[id]).toEqual({ name, use });
    expect(en.auth.readOnlyNote).toBe(READ_ONLY_NOTE);
    expect(FAQ.some(({ a }) => a.includes(PERMISSIONS_TEXT))).toBe(true);
  });

  // "It never writes to your repositories" has to stay true.
  it("sends GitHub no GraphQL mutation", () => {
    const writers = sources.filter(([, code]) =>
      /\bmutation\b\s*\w*\s*[({]/.test(code)
    );
    expect(writers.map(([path]) => path)).toEqual([]);
  });

  it("sends GitHub nothing but reads and token exchanges", () => {
    const calls = sources.flatMap(([path, code]) =>
      [...code.matchAll(/githubRequest\(/g)].map(({ index }) => ({
        path,
        // The address and the options that follow it.
        call: code.slice(index, index + 260),
      }))
    );
    expect(calls.length).toBeGreaterThan(20);
    const writes = calls.filter(({ call }) => {
      const method = /method:\s*"(\w+)"/.exec(call)?.[1] ?? "GET";
      if (method === "GET") return false;
      return !(
        method === "POST" &&
        /graphql|login\/oauth\/access_token|\/access_tokens/i.test(call)
      );
    });
    expect(writes).toEqual([]);
  });
});
