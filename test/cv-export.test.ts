import { inflateSync } from "node:zlib";
import { describe, it, expect } from "vitest";
import {
  resumeFileSlug,
  resumeToMarkdown,
  resumeToPdf,
  toPdfSafeText,
} from "../src/lib/cv/cv-export";
import { cleanPlainText, safeParseJSON } from "../src/lib/cv/cv-ai-generator";
import { domainLabel } from "../src/lib/cv/cv-prompts";
import type { ResumeContent } from "@/types/cv-types";

const makeContent = (
  overrides: Partial<ResumeContent> = {}
): ResumeContent => ({
  role: "Full Stack Developer",
  profile: {
    name: "Ada Lovelace",
    login: "ada",
    email: "ada@example.com",
    location: "London",
    website: "ada.dev",
  },
  professionalSummary: "Full-stack developer shipping TypeScript services.",
  bulletPoints: [
    {
      text: "Built the sync engine.",
      repository: "app",
      confidence: 90,
      technologies: [],
    },
  ],
  projectDescriptions: [
    {
      name: "app",
      nameWithOwner: "ada/app",
      url: "https://github.com/ada/app",
      description: "An app.",
      highlights: ["Merged 3 pull requests"],
      technologies: ["TypeScript", "React"],
    },
  ],
  skillSummary: "",
  skills: [{ category: "Languages", skills: ["TypeScript", "Python"] }],
  generatedAt: "2026-01-01T00:00:00.000Z",
  ...overrides,
});

describe("toPdfSafeText", () => {
  it("maps arrows and dashes that Helvetica cannot draw", () => {
    expect(toPdfSafeText("A → B ≥ 2 ‑ ok")).toBe("A -> B >= 2 - ok");
  });

  it("preserves Latin accents supplied as decomposed Unicode in PDF text", () => {
    expect(toPdfSafeText("Jose\u0301 Mun\u0303oz")).toBe("José Muñoz");
    expect(toPdfSafeText("cafe\u0301 → production 🚀")).toBe(
      "café -> production"
    );
  });

  it("drops emoji but keeps Latin-1 and typographic quotes", () => {
    expect(toPdfSafeText("Shipped 🚀 café “fast”")).toBe("Shipped café “fast”");
  });

  it("writes an accented letter the font lacks as its base letter", () => {
    expect(toPdfSafeText("Łukasz Wiśniewski")).toBe("Lukasz Wisniewski");
    expect(toPdfSafeText("Ayşe Doğan")).toBe("Ayse Dogan");
    expect(toPdfSafeText("Nguyễn Đức")).toBe("Nguyen Duc");
    // í and á are in the font, so they stay.
    expect(toPdfSafeText("Jiří Dvořák")).toBe("Jirí Dvorák");
  });

  it("keeps the WinAnsi letters the font can draw", () => {
    expect(toPdfSafeText("Šimon Žák, Œuvre by Ÿves")).toBe(
      "Šimon Žák, Œuvre by Ÿves"
    );
  });

  it("does not turn a symbol or another script into something else", () => {
    // ≠ decomposes to = plus a combining slash, which would flip its meaning.
    expect(toPdfSafeText("a ≠ b")).toBe("a b");
    expect(toPdfSafeText("विकास Sharma 李雷")).toBe("Sharma");
  });
});

describe("resumeToMarkdown", () => {
  it("leads with the person's name, role and contact links", () => {
    const md = resumeToMarkdown(makeContent());
    expect(md.startsWith("# Ada Lovelace\n")).toBe(true);
    expect(md).toContain("**Full Stack Developer**");
    expect(md).toContain("[github.com/ada](https://github.com/ada)");
    expect(md).toContain("## Key Contributions");
    expect(md).not.toContain("Generated at");
  });

  it("falls back to the login when the profile has no name", () => {
    const md = resumeToMarkdown(
      makeContent({
        profile: {
          name: null,
          login: "ada",
          email: null,
          location: null,
          website: null,
        },
      })
    );
    expect(md.startsWith("# ada\n")).toBe(true);
  });

  it("omits unsafe javascript/data project and website links", () => {
    const md = resumeToMarkdown(
      makeContent({
        profile: {
          name: "Ada Lovelace",
          login: "ada",
          email: "ada@example.com",
          location: null,
          website: "javascript:alert(1)",
        },
        projectDescriptions: [
          {
            name: "evil-app",
            nameWithOwner: "ada/evil-app",
            url: "javascript:alert(1)",
            description: "Desc",
            highlights: [],
            technologies: [],
          },
          {
            name: "data-app",
            nameWithOwner: "ada/data-app",
            url: "data:text/html,<script>alert(1)</script>",
            description: "Desc",
            highlights: [],
            technologies: [],
          },
        ],
      })
    );
    expect(md).not.toContain("javascript:");
    expect(md).not.toContain("data:text/html");
    expect(md).toContain("### evil-app\n");
    expect(md).toContain("### data-app\n");
  });

  it("drops blank skill entries and skips empty skill categories", () => {
    const md = resumeToMarkdown(
      makeContent({
        skills: [
          { category: "Languages", skills: ["TypeScript", "", "  ", "Go"] },
          { category: "Empty", skills: ["", "   "] },
        ],
      })
    );
    expect(md).toContain("- **Languages:** TypeScript, Go");
    expect(md).not.toContain("Empty");
  });
});

describe("resumeFileSlug", () => {
  it("includes the login and role", () => {
    expect(resumeFileSlug(makeContent())).toBe(
      "resume-ada-full-stack-developer"
    );
  });
});

describe("resumeToPdf", () => {
  it("uses the GitHub login when the display name has no supported PDF characters", async () => {
    const buf = Buffer.from(
      await resumeToPdf(
        makeContent({
          profile: {
            name: "ध्रुव देसाई",
            login: "dhruvdesai793",
            email: null,
            location: null,
            website: null,
          },
        })
      )
    );
    const streams = buf
      .toString("latin1")
      .matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g);
    const pdfText = [...streams]
      .flatMap(([, stream]) => {
        try {
          return [
            inflateSync(Buffer.from(stream, "latin1")).toString("latin1"),
          ];
        } catch {
          return [];
        }
      })
      .join("\n");

    expect(pdfText).toMatch(/\(dhruvdesai793\)\s*Tj/);
  });

  it("renders a PDF document", async () => {
    const buf = Buffer.from(await resumeToPdf(makeContent()));
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
  });

  it("keeps every letter of an accented display name", async () => {
    const buf = Buffer.from(
      await resumeToPdf(
        makeContent({
          profile: {
            name: "Łukasz Wiśniewski",
            login: "lwisniewski",
            email: null,
            location: null,
            website: null,
          },
        })
      )
    );
    // The document's author field is stored uncompressed.
    expect(buf.toString("latin1")).toContain("(Lukasz Wisniewski)");
  });

  it("paginates long content instead of drawing off the page", async () => {
    const many = Array.from({ length: 80 }, (_, i) => ({
      text: `Contribution ${i} with enough words to wrap onto a second line of the resume body text.`,
      repository: "app",
      confidence: 90,
      technologies: [],
    }));
    const buf = Buffer.from(
      await resumeToPdf(makeContent({ bulletPoints: many }))
    );
    const pages = buf.toString("latin1").match(/\/Type \/Page\b/g) ?? [];
    expect(pages.length).toBeGreaterThan(1);
  });

  it("skips unsafe javascript: project links in PDF exports", async () => {
    const buf = Buffer.from(
      await resumeToPdf(
        makeContent({
          profile: {
            name: "Ada Lovelace",
            login: "ada",
            email: "ada@example.com",
            location: "London",
            website: "javascript:alert(1)",
          },
          projectDescriptions: [
            {
              name: "unsafe-app",
              nameWithOwner: "ada/unsafe-app",
              url: "javascript:alert(1)",
              description: "An app.",
              highlights: [],
              technologies: [],
            },
          ],
          skills: [{ category: "Empty", skills: ["", "  "] }],
        })
      )
    );
    expect(buf.subarray(0, 4).toString()).toBe("%PDF");
    expect(buf.toString("latin1")).not.toContain("javascript:alert(1)");
  });
});

describe("AI output cleanup", () => {
  it("parses JSON wrapped in a preamble", () => {
    expect(
      safeParseJSON<number[]>(
        "Here are the bullets:\n[1, 2, 3]\nHope this helps!"
      )
    ).toEqual([1, 2, 3]);
  });

  it("parses fenced JSON", () => {
    expect(safeParseJSON<{ a: number }>('```json\n{"a": 1}\n```')).toEqual({
      a: 1,
    });
  });

  it("returns null for non-JSON", () => {
    expect(safeParseJSON("no json here")).toBeNull();
  });

  it("strips summary preambles and quotes", () => {
    expect(
      cleanPlainText('Here is a professional summary:\n"Builds things."')
    ).toBe("Builds things.");
  });

  it("labels engineering domains for humans", () => {
    expect(domainLabel("AI_ML")).toBe("AI/ML");
    expect(domainLabel("Frontend")).toBe("frontend");
  });
});
