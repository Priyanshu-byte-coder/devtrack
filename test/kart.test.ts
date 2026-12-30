import { existsSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";

const game = readFileSync("public/kart.js", "utf8");
const offline = readFileSync("public/offline.html", "utf8");

it("keeps the offline page to files the service worker precaches", () => {
  const urls = [
    ...offline.matchAll(/(?:src|href)="([^"]+)"|url\("([^"]+)"\)/g),
  ];
  const files = urls.map((match) => match[1] ?? match[2]);

  expect(files).toEqual(["/fonts/jersey-10.woff2", "/kart.js"]);
  for (const file of files) expect(existsSync(`public${file}`)).toBe(true);
  expect(game).not.toMatch(/\bimport\b\s*[({"]|\bfetch\(/);
});

it("knows every scene the pages ask for", () => {
  const component = readFileSync("src/components/kart/Kart.tsx", "utf8");
  const type = component.match(/type KartScene =([^;]+);/)![1];
  const scenes = [...type.matchAll(/"(\w+)"/g)].map((match) => match[1]);
  const drawn = game.match(/const ALT = \{([\s\S]*?)\n {2}\};/)![1];

  expect([...drawn.matchAll(/^ {4}(\w+):/gm)].map((match) => match[1])).toEqual(
    scenes
  );
});
