/**
 * Every route sends the browser only some translation namespaces: the shell
 * ones from the root layout plus whatever its layouts add with <IntlScope>.
 * A client component that uses a namespace its route doesn't send renders raw
 * keys, so this walks each route's imports and checks the namespaces it can
 * reach are all sent.
 */
import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, join, normalize, relative, sep } from "node:path";
import { SHELL_NAMESPACES } from "@/i18n/messages";

const SRC = join(process.cwd(), "src");
const APP = join(SRC, "app");
const ROUTE_FILES = [
  "page.tsx",
  "layout.tsx",
  "loading.tsx",
  "error.tsx",
  "not-found.tsx",
];

function resolveImport(spec: string, from: string): string | null {
  let base: string;
  if (spec.startsWith("@/")) base = join(SRC, spec.slice(2));
  else if (spec.startsWith(".")) base = normalize(join(dirname(from), spec));
  else return null;
  for (const ext of ["", ".tsx", ".ts", "/index.tsx", "/index.ts"]) {
    const file = base + ext;
    if (existsSync(file) && statSync(file).isFile()) return file;
  }
  return null;
}

const IMPORT = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;
// The namespace is the first segment: useTranslations("settings.share").
const USES = /useTranslations\(\s*["'`]([A-Za-z]+)/g;

const CLIENT = /^["']use client["']/m;

/**
 * Namespaces client components reach from a file, stopping at an
 * <IntlScope namespaces="all">. A component only server components import
 * reads its texts on the server, so the browser never needs them.
 */
function reachable(entry: string): Set<string> {
  const seen = new Set<string>();
  const found = new Set<string>();
  const stack = [{ file: entry, client: false }];
  while (stack.length) {
    const { file, client: inClient } = stack.pop()!;
    const source = readFileSync(file, "utf8");
    // Everything a client component imports is in the browser too.
    const client = inClient || CLIENT.test(source);
    const key = `${file}:${client}`;
    if (seen.has(key)) continue;
    seen.add(key);
    if (client) for (const [, ns] of source.matchAll(USES)) found.add(ns);
    // Below this, the signed-in app gets every namespace.
    if (file !== entry && source.includes('<IntlScope namespaces="all"'))
      continue;
    for (const [, spec] of source.matchAll(IMPORT)) {
      const next = resolveImport(spec, file);
      if (next) stack.push({ file: next, client });
    }
  }
  return found;
}

/** Namespaces a route directory's layouts send, or "all". */
function sent(dir: string): Set<string> | "all" {
  const names = new Set<string>(SHELL_NAMESPACES);
  for (let d = dir; d.startsWith(APP); d = dirname(d)) {
    const layout = join(d, "layout.tsx");
    if (!existsSync(layout)) continue;
    const source = readFileSync(layout, "utf8");
    if (source.includes('<IntlScope namespaces="all"')) return "all";
    const scope = /<IntlScope\s+namespaces=\{\[([^\]]*)\]\}/.exec(source);
    if (scope)
      for (const [, ns] of scope[1].matchAll(/"([A-Za-z]+)"/g)) names.add(ns);
  }
  return names;
}

function routeDirs(dir: string): string[] {
  const out = [dir];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) out.push(...routeDirs(full));
  }
  return out;
}

describe("translation namespaces per route", () => {
  it("sends every namespace a route's client components use", () => {
    const missing: string[] = [];
    for (const dir of routeDirs(APP)) {
      const scope = sent(dir);
      if (scope === "all") continue;
      for (const name of ROUTE_FILES) {
        const file = join(dir, name);
        if (!existsSync(file)) continue;
        for (const ns of reachable(file))
          if (!scope.has(ns))
            missing.push(`${relative(SRC, file).split(sep).join("/")}: ${ns}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it("keeps the root layout to the shell namespaces", () => {
    const layout = readFileSync(join(APP, "layout.tsx"), "utf8");
    expect(layout).toContain("SHELL_NAMESPACES");
  });
});
