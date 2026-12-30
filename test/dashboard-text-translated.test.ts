import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import en from "../messages/en.json";
import es from "../messages/es.json";
import hi from "../messages/hi.json";
import ptBR from "../messages/pt-BR.json";

/**
 * Every word a signed-in person reads on the dashboard and settings pages comes
 * from messages/*.json. This reads the source of those pages, and everything
 * they import, and fails on text typed straight into a component.
 */
const ROOT = path.resolve(__dirname, "..");

/** Names, and the word the delete form checks for: the same in every language. */
const ALLOWED = new Set([
  "DEVTRACK",
  "devtrack.live/u/",
  "UTC",
  "XP",
  "GitHub",
  "DELETE",
]);

/** Still in English. Take a file off this list once it is translated. */
const NOT_TRANSLATED_YET = [
  "src/components/gamification/LevelUpCelebration.tsx",
];

const TEXT_ATTRIBUTES =
  /^(aria-label|title|placeholder|alt|label|description)$/;

const hasWords = (text: string) =>
  /\p{L}{2}/u.test(text.replace(/&[a-z]+;/g, "")) &&
  !text.startsWith("https://") &&
  !ALLOWED.has(text.trim());

function resolveImport(from: string, specifier: string) {
  const base = specifier.startsWith("@/")
    ? path.join(ROOT, "src", specifier.slice(2))
    : specifier.startsWith(".")
      ? path.join(path.dirname(from), specifier)
      : null;
  if (!base) return null;
  return (
    [base, `${base}.tsx`, `${base}.ts`, `${base}/index.tsx`, `${base}/index.ts`]
      .filter((file) => /\.tsx?$/.test(file))
      .find((file) => existsSync(file) && statSync(file).isFile()) ?? null
  );
}

function dashboardFiles() {
  const queue = readdirSync(path.join(ROOT, "src/app/dashboard"), {
    recursive: true,
  })
    .map(String)
    .filter((file) => file.endsWith(".tsx"))
    .map((file) => path.join(ROOT, "src/app/dashboard", file));
  const seen = new Set<string>();
  while (queue.length > 0) {
    const file = queue.pop()!;
    if (seen.has(file)) continue;
    seen.add(file);
    const source = readFileSync(file, "utf8");
    for (const [, specifier] of source.matchAll(
      /(?:from\s*|import\(\s*|import\s+)["']([^"']+)["']/g
    )) {
      const next = resolveImport(file, specifier);
      if (next) queue.push(next);
    }
  }
  return [...seen].sort();
}

/** The words typed into an expression, wherever a `? :`, `??` or `||` hides them. */
function typedText(node: ts.Expression): string[] {
  // "accounts.loadFailed" and "idle" are keys and states, not sentences.
  if (ts.isStringLiteralLike(node)) {
    return /^[a-z][\w.]*$/.test(node.text) ? [] : [node.text];
  }
  if (ts.isTemplateExpression(node)) {
    return [
      [node.head, ...node.templateSpans.map((span) => span.literal)]
        .map((part) => part.text)
        .join(" "),
    ];
  }
  if (ts.isParenthesizedExpression(node)) return typedText(node.expression);
  if (ts.isConditionalExpression(node)) {
    // `t ? t("key") : "English"` is a fallback for callers without a translator.
    if (node.condition.getText() === "t") return [];
    return [...typedText(node.whenTrue), ...typedText(node.whenFalse)];
  }
  if (
    ts.isBinaryExpression(node) &&
    /^(\|\||\?\?|&&|\+)$/.test(node.operatorToken.getText())
  ) {
    return [...typedText(node.left), ...typedText(node.right)];
  }
  return [];
}

function hardcodedText(file: string, source: string) {
  const tree = ts.createSourceFile(
    file,
    source,
    ts.ScriptTarget.Latest,
    true,
    file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const found: string[] = [];
  const check = (node: ts.Node, texts: string[]) => {
    for (const text of texts.filter(hasWords)) {
      const line = tree.getLineAndCharacterOfPosition(node.getStart()).line + 1;
      const name = path.relative(ROOT, file).replace(/\\/g, "/");
      found.push(`${name}:${line} ${text.replace(/\s+/g, " ").trim()}`);
    }
  };
  const visit = (node: ts.Node) => {
    if (ts.isJsxText(node)) check(node, [node.text]);
    if (
      ts.isJsxAttribute(node) &&
      TEXT_ATTRIBUTES.test(node.name.getText()) &&
      node.initializer
    ) {
      const value = node.initializer;
      if (ts.isStringLiteral(value)) check(node, [value.text]);
      else if (ts.isJsxExpression(value) && value.expression) {
        check(node, typedText(value.expression));
      }
    }
    if (
      ts.isJsxExpression(node) &&
      node.expression &&
      !ts.isJsxAttribute(node.parent)
    ) {
      check(node, typedText(node.expression));
    }
    if (
      ts.isCallExpression(node) &&
      /^(toast(\.\w+)?|set\w*Error)$/.test(node.expression.getText()) &&
      node.arguments[0]
    ) {
      check(node, typedText(node.arguments[0]));
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

function keys(value: unknown, prefix = ""): string[] {
  if (typeof value !== "object" || value === null) return [prefix];
  return Object.entries(value).flatMap(([key, child]) =>
    keys(child, prefix ? `${prefix}.${key}` : key)
  );
}

describe("dashboard and settings text", () => {
  it("finds text typed into a component", () => {
    const found = hardcodedText(
      path.join(ROOT, "src/Example.tsx"),
      `const A = () => <p title="Close" aria-label={open ? t("a") : "Open it"}>
        Hello {name} {busy ? "Saving" : t("save")}
        <b className="big">{t("ok")}</b>
      </p>;
      toast.error(data.error || "It failed");`
    );
    expect(found.map((line) => line.replace(/^\S+ /, ""))).toEqual([
      "Close",
      "Open it",
      "Hello",
      "Saving",
      "It failed",
    ]);
  });

  it("comes from the messages files", () => {
    const files = dashboardFiles().filter(
      (file) =>
        !NOT_TRANSLATED_YET.includes(
          path.relative(ROOT, file).replace(/\\/g, "/")
        )
    );
    expect(files.length).toBeGreaterThan(100);
    expect(
      files.flatMap((file) => hardcodedText(file, readFileSync(file, "utf8")))
    ).toEqual([]);
  });

  it.each([
    ["es", es],
    ["hi", hi],
    ["pt-BR", ptBR],
  ])("has the same settings and dashboard messages in %s", (_, messages) => {
    for (const area of ["hq", "settings", "activity", "dashboard"] as const) {
      expect(keys(messages[area]).sort()).toEqual(keys(en[area]).sort());
    }
  });
});
