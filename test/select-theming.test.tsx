import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import {
  Select,
  SelectOption,
  nativeSelectClass,
} from "@/components/ui/select";

function collectTsxFiles(dir: string): string[] {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];

  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectTsxFiles(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".tsx")) {
      files.push(fullPath);
    }
  }

  return files;
}

function extractSelectOpenTags(source: string): string[] {
  const tags: string[] = [];
  const regex = /<select\b/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(source)) !== null) {
    let idx = match.index;
    let braceDepth = 0;
    let quote: '"' | "'" | "`" | null = null;

    while (idx < source.length) {
      const ch = source[idx];
      if (quote) {
        if (ch === "\\" && idx + 1 < source.length) {
          idx += 2;
          continue;
        }
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'" || ch === "`") {
        quote = ch;
      } else if (ch === "{") {
        braceDepth += 1;
      } else if (ch === "}") {
        braceDepth = Math.max(0, braceDepth - 1);
      } else if (ch === ">" && braceDepth === 0) {
        tags.push(source.slice(match.index, idx + 1));
        break;
      }
      idx += 1;
    }
  }

  return tags;
}

describe("native <select> theming", () => {
  it("renders Select and SelectOption with theme tokens, focus ring, and square corners", () => {
    render(
      <Select aria-label="Theme test select" defaultValue="a">
        <SelectOption value="a">Option A</SelectOption>
        <SelectOption value="b">Option B</SelectOption>
      </Select>
    );

    const select = screen.getByRole("combobox", { name: "Theme test select" });
    expect(select.className).toContain("bg-[var(--control)]");
    expect(select.className).toContain("text-[var(--foreground)]");
    expect(select.className).toContain("border-[var(--border)]");
    expect(select.className).toContain("focus-visible:ring-2");
    expect(select.className).toContain(
      "focus-visible:ring-[var(--focus-ring)]"
    );
    expect(select.className).not.toMatch(
      /\brounded-(?:sm|md|lg|xl|2xl|full)\b/
    );

    const option = screen.getByRole("option", { name: "Option A" });
    expect(option.className).toContain("bg-[var(--control)]");
    expect(option.className).toContain("text-[var(--foreground)]");
  });

  it("applies nativeSelectClass without rounded corners to every <select> in src/**/*.tsx", () => {
    const srcDir = path.resolve(process.cwd(), "src");
    const tsxFiles = collectTsxFiles(srcDir);
    const selectFiles = tsxFiles.filter((file) =>
      fs.readFileSync(file, "utf8").includes("<select")
    );

    expect(selectFiles.length).toBeGreaterThanOrEqual(14);
    expect(nativeSelectClass).toContain("bg-[var(--control)]");
    expect(nativeSelectClass).toContain("text-[var(--foreground)]");
    expect(nativeSelectClass).toContain("border-[var(--border)]");
    expect(nativeSelectClass).toContain("focus-visible:ring-2");

    for (const file of selectFiles) {
      const source = fs.readFileSync(file, "utf8");
      const tags = extractSelectOpenTags(source);
      expect(tags.length).toBeGreaterThan(0);

      for (const tag of tags) {
        if (!file.endsWith(path.join("components", "ui", "select.tsx"))) {
          // Pages in the night look style theirs in a CSS module.
          expect(tag, `${file} should use nativeSelectClass`).toMatch(
            /nativeSelectClass|className=\{css\./
          );
        }
        expect(tag, `${file} should keep square arcade corners`).not.toMatch(
          /\brounded-(?:md|lg|xl|2xl)\b/
        );
      }
    }
  });

  it("themes native option lists and the wrapped cabinet in globals.css", () => {
    const css = fs.readFileSync(
      path.resolve(process.cwd(), "src/app/globals.css"),
      "utf8"
    );

    expect(css).toContain("select option");
    expect(css).toContain("background-color: var(--control)");
    expect(css).toContain("color: var(--foreground)");
  });
});
