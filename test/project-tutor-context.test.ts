import { describe, expect, it } from "vitest";
import {
  buildFallbackTutorQuestions,
  buildTutorContext,
  parseTutorQuestions,
  selectKeyFiles,
} from "@/lib/project-tutor-context";

const VALID_QUESTIONS = {
  easy: ["Easy one?", "Easy two?", "Easy three?"],
  medium: ["Medium one?", "Medium two?", "Medium three?"],
  advanced: ["Advanced one?", "Advanced two?", "Advanced three?"],
};

describe("parseTutorQuestions", () => {
  it("accepts valid 3/3/3 JSON", () => {
    expect(parseTutorQuestions(JSON.stringify(VALID_QUESTIONS))).toEqual(
      VALID_QUESTIONS
    );
  });

  it("accepts valid JSON wrapped in markdown fences", () => {
    const fenced = `\`\`\`json\n${JSON.stringify(VALID_QUESTIONS)}\n\`\`\``;
    expect(parseTutorQuestions(fenced)).toEqual(VALID_QUESTIONS);
  });

  it("accepts JSON wrapped in a short prose sentence", () => {
    const wrapped = `Here are the questions: ${JSON.stringify(VALID_QUESTIONS)}`;
    expect(parseTutorQuestions(wrapped)).toEqual(VALID_QUESTIONS);
  });

  it("rejects malformed JSON", () => {
    expect(parseTutorQuestions("not json at all")).toBeNull();
    expect(parseTutorQuestions('{"easy": [')).toBeNull();
    expect(parseTutorQuestions("")).toBeNull();
  });

  it("rejects the wrong number of questions per level", () => {
    expect(
      parseTutorQuestions(
        JSON.stringify({
          easy: ["Only one?"],
          medium: VALID_QUESTIONS.medium,
          advanced: VALID_QUESTIONS.advanced,
        })
      )
    ).toBeNull();
    expect(
      parseTutorQuestions(
        JSON.stringify({
          easy: [...VALID_QUESTIONS.easy, "Extra?"],
          medium: VALID_QUESTIONS.medium,
          advanced: VALID_QUESTIONS.advanced,
        })
      )
    ).toBeNull();
  });

  it("rejects empty strings and non-string entries", () => {
    expect(
      parseTutorQuestions(
        JSON.stringify({
          easy: ["Fine?", "  ", "Also fine?"],
          medium: VALID_QUESTIONS.medium,
          advanced: VALID_QUESTIONS.advanced,
        })
      )
    ).toBeNull();
    expect(
      parseTutorQuestions(
        JSON.stringify({
          easy: ["Fine?", 42, "Also fine?"],
          medium: VALID_QUESTIONS.medium,
          advanced: VALID_QUESTIONS.advanced,
        })
      )
    ).toBeNull();
  });

  it("rejects a missing level or an extra key", () => {
    expect(
      parseTutorQuestions(
        JSON.stringify({
          easy: VALID_QUESTIONS.easy,
          medium: VALID_QUESTIONS.medium,
        })
      )
    ).toBeNull();
    expect(
      parseTutorQuestions(
        JSON.stringify({ ...VALID_QUESTIONS, bonus: ["Nope?"] })
      )
    ).toBeNull();
  });

  it("rejects duplicated questions across levels", () => {
    expect(
      parseTutorQuestions(
        JSON.stringify({
          easy: ["Same question?", "Easy two?", "Easy three?"],
          medium: ["Same question?", "Medium two?", "Medium three?"],
          advanced: VALID_QUESTIONS.advanced,
        })
      )
    ).toBeNull();
  });
});

describe("buildTutorContext", () => {
  it("includes file names, tech and commits from real input only", () => {
    const context = buildTutorContext(
      {
        name: "Agent Approval Gateway",
        description:
          "Gateway that intercepts AI-agent tool calls and validates them with Zod schemas.",
        topics: ["mcp", "ai-agents"],
        stargazers_count: 42,
      },
      "Next.js dashboard, FastAPI service, PostgreSQL storage and MCP tool calling.",
      { TypeScript: 9000, Python: 4000 },
      {
        fileTree: [
          "package.json",
          "src/gateway.ts",
          "src/mcp/server.ts",
          "src/approval/dashboard.tsx",
        ],
        keyFiles: [
          {
            path: "src/gateway.ts",
            excerpt:
              "export function validateToolCall(call) { /* Zod check */ }",
          },
          {
            path: "src/mcp/server.ts",
            excerpt: "export const mcpServer = createMcpServer();",
          },
        ],
        recentCommits: [{ message: "Add duplicate-approval prevention" }],
      }
    );

    expect(context).toContain("Agent Approval Gateway");
    expect(context).toContain("TypeScript, Python");
    expect(context).toContain("src/gateway.ts");
    expect(context).toContain("src/mcp/server.ts");
    expect(context).toContain("validateToolCall");
    expect(context).toContain("Add duplicate-approval prevention");
    expect(context).toContain("Next.js dashboard");
  });

  it("never invents tech that was not passed in", () => {
    const context = buildTutorContext(
      { name: "demo", description: "Demo repository" },
      "A small demo.",
      { TypeScript: 1000 },
      { fileTree: ["package.json"], keyFiles: [], recentCommits: [] }
    );

    expect(context).toContain("TypeScript");
    expect(context).not.toContain("Rust");
    expect(context).not.toContain("Go");
    expect(context).not.toContain("Kubernetes");
  });

  it("omits empty sections instead of fabricating them", () => {
    const context = buildTutorContext(
      { name: "demo", description: "Demo repository" },
      "",
      {},
      {}
    );

    expect(context).toContain("Project: demo");
    expect(context).not.toContain("File tree:");
    expect(context).not.toContain("Recent commits:");
  });
});

describe("buildFallbackTutorQuestions", () => {
  it("names the repo and its real tech, never the old generic list", () => {
    const questions = buildFallbackTutorQuestions({
      repoName: "Agent Approval Gateway",
      techStack: ["TypeScript", "Python"],
      topFile: "src/gateway.ts",
    });

    const all = [...questions.easy, ...questions.medium, ...questions.advanced];
    expect(all).toHaveLength(9);
    for (const q of all) {
      expect(q).toContain("Agent Approval Gateway");
    }
    expect(all.join(" ")).toContain("TypeScript");
    expect(all.join(" ")).toContain("src/gateway.ts");
    expect(all).not.toContain("What technologies did you use?");
    expect(all).not.toContain("How would you scale this?");
    expect(all).not.toContain("What would you do differently?");
  });

  it("still names the repo when no tech stack is known", () => {
    const questions = buildFallbackTutorQuestions({
      repoName: "demo",
      techStack: [],
    });
    const all = [...questions.easy, ...questions.medium, ...questions.advanced];
    expect(all).toHaveLength(9);
    for (const q of all) {
      expect(q).toContain("demo");
    }
  });
});

describe("selectKeyFiles", () => {
  it("prefers package.json, then the largest src/ files, capped at 5", () => {
    const picked = selectKeyFiles([
      { path: "README.md", size: 5000 },
      { path: "package.json", size: 800 },
      { path: "src/lib/small.ts", size: 100 },
      { path: "src/app/page.tsx", size: 2000 },
      { path: "src/lib/big.ts", size: 3000 },
      { path: "node_modules/foo/index.js", size: 99999 },
      { path: "pnpm-lock.yaml", size: 99999 },
      { path: "src/extra.ts", size: 500 },
      { path: "src/more.ts", size: 400 },
    ]);

    expect(picked[0]).toBe("package.json");
    expect(picked).toContain("src/lib/big.ts");
    expect(picked).toContain("src/app/page.tsx");
    expect(picked).toHaveLength(5);
    expect(picked).not.toContain("node_modules/foo/index.js");
    expect(picked).not.toContain("pnpm-lock.yaml");
    expect(picked).not.toContain("README.md");
  });
});
