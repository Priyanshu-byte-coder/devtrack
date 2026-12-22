#!/usr/bin/env npx tsx
/**
 * Check that all <img> and <Image> elements in src/ have alt attributes.
 * Run with: pnpm tsx scripts/check-alt-attributes.ts
 */

import { readFileSync, readdirSync } from "fs";
import { join } from "path";

const SRC_DIR = join(__dirname, "..", "src");

function findFiles(dir: string): string[] {
  const files: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...findFiles(fullPath));
    } else if (/\.(tsx?|jsx?)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

function checkFile(
  filePath: string
): Array<{ line: number; tag: string; issue: string }> {
  const content = readFileSync(filePath, "utf-8");
  const issues: Array<{ line: number; tag: string; issue: string }> = [];

  // Find all <img> tags (including multiline) - match from <img to /> or >
  const imgRegex = /<img\b[^>]*(?:\/>|>)/gs;
  let match;
  while ((match = imgRegex.exec(content)) !== null) {
    const tag = match[0];
    // Skip if this is inside a comment or string literal
    const beforeTag = content.substring(0, match.index);
    if (isInCommentOrString(beforeTag, content)) {
      continue;
    }
    const lineNum = beforeTag.split("\n").length;
    if (!/alt\s*=/.test(tag)) {
      issues.push({
        line: lineNum,
        tag: tag.substring(0, 200),
        issue: "Missing alt attribute",
      });
    }
  }

  // Find all <Image> tags (Next.js Image component)
  const imageRegex = /<Image\b[^>]*(?:\/>|>)/gs;
  while ((match = imageRegex.exec(content)) !== null) {
    const tag = match[0];
    const beforeTag = content.substring(0, match.index);
    if (isInCommentOrString(beforeTag, content)) {
      continue;
    }
    const lineNum = beforeTag.split("\n").length;
    if (!/alt\s*=/.test(tag)) {
      issues.push({
        line: lineNum,
        tag: tag.substring(0, 200),
        issue: "Missing alt attribute",
      });
    }
  }

  return issues;
}

function isInCommentOrString(beforeTag: string, fullContent: string): boolean {
  // Check if we're inside a single-line comment
  const lastNewline = beforeTag.lastIndexOf("\n");
  const currentLine = beforeTag.substring(lastNewline + 1);
  if (currentLine.trimStart().startsWith("//")) {
    return true;
  }

  // Check for multi-line comment /* ... */
  const openComment = beforeTag.lastIndexOf("/*");
  const closeComment = beforeTag.lastIndexOf("*/");
  if (openComment > closeComment) {
    return true;
  }

  // Check if the match appears to be inside a regex literal (e.g., /<img...>/)
  // Look at the full line context
  const lineStart = beforeTag.lastIndexOf("\n") + 1;
  const lineEnd = fullContent.indexOf("\n", lineStart);
  const currentLineFull =
    lineEnd === -1
      ? fullContent.substring(lineStart)
      : fullContent.substring(lineStart, lineEnd);

  // If the line contains matchAll, match, test, exec, replace with a regex containing <img
  if (/(matchAll|match|test|exec|replace|search)\s*\(/.test(currentLineFull)) {
    // Check if <img is inside a regex literal on this line
    const imgIndex = currentLineFull.indexOf("<img");
    if (imgIndex > 0) {
      const beforeImg = currentLineFull.substring(0, imgIndex);
      // Count unescaped forward slashes before <img
      let slashCount = 0;
      for (let i = 0; i < beforeImg.length; i++) {
        if (beforeImg[i] === "/" && (i === 0 || beforeImg[i - 1] !== "\\")) {
          slashCount++;
        }
      }
      // If odd number of slashes, <img is inside a regex literal
      if (slashCount % 2 === 1) {
        return true;
      }
    }
  }

  return false;
}

function main() {
  const files = findFiles(SRC_DIR);
  let totalIssues = 0;

  for (const file of files) {
    const issues = checkFile(file);
    if (issues.length > 0) {
      console.log(`\n${file}:`);
      for (const issue of issues) {
        console.log(`  Line ${issue.line}: ${issue.issue}`);
        console.log(`    ${issue.tag}`);
        totalIssues++;
      }
    }
  }

  if (totalIssues === 0) {
    console.log("✅ All <img> and <Image> elements have alt attributes.");
  } else {
    console.log(`\n❌ Found ${totalIssues} image(s) missing alt attributes.`);
    process.exit(1);
  }
}

main();
