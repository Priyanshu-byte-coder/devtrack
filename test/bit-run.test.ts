import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const game = readFileSync("public/bit-run.js", "utf8");
const offline = readFileSync("public/offline.html", "utf8");

it("keeps the offline page to files the service worker precaches", () => {
  const urls = [
    ...offline.matchAll(/(?:src|href)="([^"]+)"|url\("([^"]+)"\)/g),
  ];
  const files = urls.map((match) => match[1] ?? match[2]);

  expect(files).toEqual(["/fonts/jersey-10.woff2", "/bit-run.js"]);
  for (const file of files) expect(existsSync(`public${file}`)).toBe(true);
  expect(game).not.toMatch(/\bimport\b\s*[({"]|\bfetch\(/);
});

it("knows every scene the pages ask for", () => {
  const component = readFileSync("src/components/run/Run.tsx", "utf8");
  const type = component.match(/type RunScene =([^;]+);/)![1];
  const scenes = [...type.matchAll(/"(\w+)"/g)].map((match) => match[1]);
  expect(scenes).toEqual(["run", "edge", "bump"]);
  // run is what it draws when it is asked for nothing else.
  for (const scene of scenes) expect(game).toContain(`"${scene}"`);
});
