import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { CardArt } from "@/lib/gamification/share-card";

const SITE_URL = process.env.NEXT_PUBLIC_APP_URL ?? "https://devtrack.live";

const loaded = new Map<string, Promise<Buffer>>();

/**
 * A file from public/, read once per server. next.config.mjs ships the two
 * folders used here with the server code; if a host leaves them out anyway,
 * the site's own copy is the same file.
 */
function publicFile(folder: "fonts" | "og/art", name: string): Promise<Buffer> {
  const path = `${folder}/${name}`;
  let file = loaded.get(path);
  if (!file) {
    file = readFile(
      join(/* turbopackIgnore: true */ process.cwd(), "public", folder, name)
    ).catch(async () => {
      const res = await fetch(new URL(`/${path}`, SITE_URL));
      if (!res.ok) throw new Error(`Card file ${path}: ${res.status}`);
      return Buffer.from(await res.arrayBuffer());
    });
    // A failed read must not stick.
    file.catch(() => loaded.delete(path));
    loaded.set(path, file);
  }
  return file;
}

/** The card fonts. next/og reads TTF, not the WOFF2 the pages use. */
export async function cardFonts() {
  const [game, body] = await Promise.all([
    publicFile("fonts", "jersey-10.ttf"),
    publicFile("fonts", "chakra-petch-600.ttf"),
  ]);
  return [
    { name: "Jersey 10", data: game, weight: 400 as const },
    { name: "Chakra Petch", data: body, weight: 600 as const },
  ];
}

/** A picture for a card's `art`, as a data URI. */
export async function cardArt(name: CardArt): Promise<string> {
  const png = await publicFile("og/art", `${name}.png`);
  return `data:image/png;base64,${png.toString("base64")}`;
}
