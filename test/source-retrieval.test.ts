import { describe, expect, it } from "vitest";
import {
  selectQuestionFiles,
  selectSourceExcerpt,
} from "@/lib/source-retrieval";

describe("selectQuestionFiles", () => {
  const paths = [
    "src/app/dashboard/page.tsx",
    "src/app/dashboard/search/page.tsx",
    "src/app/dashboard/settings/page.tsx",
    "src/lib/auth.ts",
    "src/lib/configuration.ts",
    "src/lib/db.ts",
    "src/lib/log.ts",
    "src/lib/rateLimit.ts",
    "src/lib/XMLParser.ts",
    "src/lib/CSVReader.ts",
    "src/lib/APIClient.ts",
    "src/components/UploadForm.tsx",
    "server/error_handler.py",
  ];

  it.each([
    ["How does authentication work?", "src/lib/auth.ts"],
    [
      "What happens when a user uploads a file?",
      "src/components/UploadForm.tsx",
    ],
    ["Why did you add a rate limit?", "src/lib/rateLimit.ts"],
    ["How does the XML parser work?", "src/lib/XMLParser.ts"],
    ["How does the CSV reader work?", "src/lib/CSVReader.ts"],
    ["Where is the API client?", "src/lib/APIClient.ts"],
    ["How do you handle errors?", "server/error_handler.py"],
    ["Which db did you choose?", "src/lib/db.ts"],
    ["Where is the config?", "src/lib/configuration.ts"],
  ])("finds the file for %s", (question, path) => {
    expect(selectQuestionFiles(paths, question)).toEqual([path]);
  });

  it("puts the file that matches the rarer word first", () => {
    // Three files are about the dashboard, only one is about uploads.
    expect(
      selectQuestionFiles(paths, "Why is the upload not on the dashboard?")
    ).toEqual(["src/components/UploadForm.tsx", "src/app/dashboard/page.tsx"]);
  });

  it("returns at most two files", () => {
    expect(selectQuestionFiles(paths, "Explain the dashboard page")).toEqual([
      "src/app/dashboard/page.tsx",
      "src/app/dashboard/search/page.tsx",
    ]);
  });

  it("does not take a short word for the start of a longer one", () => {
    expect(selectQuestionFiles(paths, "Walk me through the login")).toEqual([]);
  });

  it("ignores file extensions", () => {
    expect(selectQuestionFiles(paths, "Why did you pick TS over PY?")).toEqual(
      []
    );
  });

  it("prioritizes an explicitly named auth.py file", () => {
    expect(
      selectQuestionFiles(
        ["src/lib/auth.ts", "src/lib/auth.js", "src/lib/auth.py"],
        "Explain auth.py"
      )[0]
    ).toBe("src/lib/auth.py");
  });

  it.each([
    "Explain legacy-auth.py",
    "Explain legacy_auth.py",
    "Explain auth.pyc",
    "Explain auth.py.bak",
    "Explain auth.py-backup",
    "Explain auth.py~",
    "Explain auth.py/index.js",
  ])(
    "uses semantic ranking when %s only partly matches a filename",
    (question) => {
      const authPaths = ["src/lib/auth.ts", "src/lib/auth.py"];
      expect(selectQuestionFiles(authPaths, question)).toEqual(authPaths);
    }
  );

  it("keeps semantic ordering for a general question after a filename query", () => {
    const authPaths = ["src/lib/auth.ts", "src/lib/auth.py"];
    expect(
      selectQuestionFiles(authPaths, "How does authentication work?", [
        "Explain auth.py",
      ])
    ).toEqual(authPaths);
  });

  it("limits explicit matches to two files, even without a semantic match", () => {
    expect(
      selectQuestionFiles(
        ["c.py", "b.py", "a.py"],
        "Compare a.py, `b.py`, and ./c.py."
      )
    ).toEqual(["c.py", "b.py"]);
  });

  it("returns nothing for a question that no path matches", () => {
    expect(selectQuestionFiles(paths, "What was the hardest part?")).toEqual(
      []
    );
    expect(selectQuestionFiles([], "How does authentication work?")).toEqual(
      []
    );
  });

  it("keeps the earlier question's file for a follow-up", () => {
    expect(
      selectQuestionFiles(paths, "Why did you do it that way?", [
        "How does authentication work?",
      ])
    ).toEqual(["src/lib/auth.ts"]);
  });

  it("forgets a question from more than two turns ago", () => {
    expect(
      selectQuestionFiles(paths, "Why?", [
        "How does authentication work?",
        "Is it fast?",
        "What was the hardest part?",
      ])
    ).toEqual([]);
  });

  it("puts a new topic before the earlier one, however long that question was", () => {
    expect(
      selectQuestionFiles(paths, "And the db?", [
        "How do the dashboard, its search page and its settings page work?",
      ])[0]
    ).toBe("src/lib/db.ts");
  });
});

describe("selectSourceExcerpt", () => {
  const source = [
    'import { cookies } from "next/headers";',
    'import { prisma } from "./db";',
    "",
    `const SESSION_DAYS = 30; // ${"a long comment ".repeat(20)}`,
    "",
    "export async function createSession(userId: string) {",
    "  return prisma.session.create({ data: { userId } });",
    "}",
    "",
    "/** Passwords are hashed with bcrypt. */",
    "export async function checkPassword(user: User, password: string) {",
    "  return bcrypt.compare(password, user.hash);",
    "}",
    "",
    "export function signOut() {",
    '  cookies().delete("sid");',
    "}",
  ].join("\n");

  it("starts at the part that matches the question", () => {
    const excerpt = selectSourceExcerpt(
      source,
      "How are passwords checked?",
      200
    );
    expect(excerpt).toMatch(
      /^\[\.\.\.\]\n\/\*\* Passwords are hashed with bcrypt\. \*\/\nexport async function checkPassword/
    );
    expect(excerpt.length).toBeLessThanOrEqual(200);
  });

  it("prefers the part where the question's words come up most", () => {
    const articles = [
      "const PAGE_SIZE = 20;",
      "",
      "export const listArticles = () =>",
      '  db.article.findMany({ orderBy: { createdAt: "desc" }, take: PAGE_SIZE });',
      "",
      "export async function createArticle(article: NewArticle) {",
      "  return db.article.create({ data: article });",
      "}",
    ].join("\n");
    expect(
      selectSourceExcerpt(articles, "How are articles created?", 150)
    ).toMatch(/^\[\.\.\.\]\nexport async function createArticle/);
  });

  it("prefers a part with both words over one that repeats a single word", () => {
    const articles = [
      "const PAGE_SIZE = 20;",
      "",
      `const names = [${"article, ".repeat(20)}];`,
      "",
      "const send = (article: Article) => publish(article);",
      "",
      "const other = 1;",
    ].join("\n");
    expect(
      selectSourceExcerpt(articles, "How are articles published?", 100)
    ).toMatch(/^\[\.\.\.\]\nconst send/);
  });

  it("brings along what comes before the part, up to a third of the room", () => {
    const bookVisit = [
      "export async function bookVisit(owner: Owner, visit: Visit) {",
      "  if (!visit.date) return invalid(visit);",
      "",
      "  await owners.save(owner);",
      "}",
    ].join("\n");
    // This would fit in 600 characters too, but not in a third of them.
    const before = `// ${"Visits. ".repeat(40)}`;
    const after = `// ${"Invoices. ".repeat(60)}`;
    expect(
      selectSourceExcerpt(
        [before, bookVisit, after].join("\n\n"),
        "How are owners saved?",
        600
      ).startsWith(`[...]\n${bookVisit}\n\n${after.slice(0, 50)}`)
    ).toBe(true);
  });

  it("returns the beginning when nothing in the file matches", () => {
    expect(selectSourceExcerpt(source, "Is it fast?", 200)).toBe(
      source.slice(0, 200)
    );
  });

  it("does not mark the beginning as a later part", () => {
    expect(
      selectSourceExcerpt(source, "Which cookies does it import?", 200)
    ).toBe(source.slice(0, 200));
  });

  it("returns a file that fits as it is", () => {
    expect(
      selectSourceExcerpt(source, "How are passwords checked?", source.length)
    ).toBe(source);
  });

  it("uses the earlier question for a follow-up", () => {
    expect(
      selectSourceExcerpt(source, "Why did you do it that way?", 200, [
        "How are passwords checked?",
      ])
    ).toContain("checkPassword");
  });

  it("finds the part in a file with Windows line endings", () => {
    expect(
      selectSourceExcerpt(
        source.replace(/\n/g, "\r\n"),
        "How are passwords checked?",
        200
      )
    ).toContain("checkPassword");
  });
});
